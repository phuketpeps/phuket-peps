/*
 * Admin authentication: one shared password (ADMIN_PASSWORD secret) -> HMAC-signed, httpOnly session cookie
 * signed with SESSION_SECRET. Both must be set as Worker secrets, or the admin stays disabled.
 */
const COOKIE = "pp_admin";
const TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const enc = new TextEncoder();

export const authEnabled = (env) => String(env.ADMIN_PASSWORD || "").length >= 12 && String(env.SESSION_SECRET || "").length >= 16;

async function sha256(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(s))));
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function checkPassword(env, input) {
  if (!authEnabled(env)) return false;
  // Compare hashes so the comparison time doesn't depend on the password length or content
  return equalBytes(await sha256(input), await sha256(env.ADMIN_PASSWORD));
}

export async function sessionCookie(env, secure) {
  const exp = String(Date.now() + TTL_MS);
  const value = `${exp}.${await hmac(env.SESSION_SECRET, exp)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${TTL_MS / 1000}${secure ? "; Secure" : ""}`;
}

export const clearCookie = (secure) => `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;

export async function isAuthed(env, request) {
  if (!authEnabled(env)) return false;
  const header = request.headers.get("Cookie") || "";
  const match = header.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!match) return false;
  const [exp, sig] = match.slice(COOKIE.length + 1).split(".");
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  return equalBytes(enc.encode(sig), enc.encode(await hmac(env.SESSION_SECRET, exp)));
}
