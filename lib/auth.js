/*
 * Admin authentication: one shared password (ADMIN_PASSWORD) -> signed, httpOnly session cookie.
 * Login attempts are rate-limited per IP.
 */
const crypto = require("crypto");

const PASSWORD = process.env.ADMIN_PASSWORD || "";
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"); // random => sessions reset on restart
const COOKIE = "pp_admin";
const TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const enabled = PASSWORD.length >= 12;

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
const sign = (payload) => crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");

function checkPassword(input) {
  return enabled && crypto.timingSafeEqual(sha(input), sha(PASSWORD));
}

function issue(res, secure) {
  const exp = String(Date.now() + TTL_MS);
  const value = `${exp}.${sign(exp)}`;
  res.cookie(COOKIE, value, { httpOnly: true, sameSite: "strict", secure, maxAge: TTL_MS, path: "/" });
}

function clear(res) {
  res.clearCookie(COOKIE, { path: "/" });
}

function readCookie(req) {
  const header = req.headers.cookie || "";
  const match = header.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : "";
}

function isAuthed(req) {
  if (!enabled) return false;
  const [exp, sig] = readCookie(req).split(".");
  if (!exp || !sig) return false;
  const expected = sign(exp);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(exp) > Date.now();
}

function requireAdmin(req, res, next) {
  if (isAuthed(req)) return next();
  res.status(401).json({ error: "Not signed in." });
}

module.exports = { enabled, checkPassword, issue, clear, isAuthed, requireAdmin };
