/* Order storage on Cloudflare D1 (SQLite). `db` is env.DB. */

const now = () => new Date().toISOString();
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

function randomString(n) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

function newOrderNo() {
  // PP-YYMMDD-XXXX (Thai date, UTC+7)
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const ymd = String(d.getUTCFullYear()).slice(2) + String(d.getUTCMonth() + 1).padStart(2, "0") + String(d.getUTCDate()).padStart(2, "0");
  return `PP-${ymd}-${randomString(4)}`;
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const hydrate = (row) => (row ? { ...row, items: JSON.parse(row.items_json) } : null);

export async function createOrder(db, o) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const orderNo = newOrderNo();
    try {
      await db.prepare(
        `INSERT INTO orders (order_no, token, status, created_at, name, email, phone, area, address, notes, items_json, subtotal, ip, user_agent)
         VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(orderNo, newToken(), now(), o.name, o.email, o.phone, o.area, o.address, o.notes || null,
        JSON.stringify(o.items), o.subtotal, o.ip || null, o.userAgent || null).run();
      return getByOrderNo(db, orderNo);
    } catch (err) {
      if (!String(err.message).includes("UNIQUE")) throw err; // retry only on an order-number collision
    }
  }
  throw new Error("Could not allocate an order number");
}

export async function getByOrderNo(db, orderNo) {
  return hydrate(await db.prepare("SELECT * FROM orders WHERE order_no = ?").bind(orderNo).first());
}

export async function listOrders(db, { status, q, limit = 500 } = {}) {
  const where = [];
  const args = [];
  if (status && status !== "all") { where.push("status = ?"); args.push(status); }
  if (q) {
    where.push("(order_no LIKE ? OR name LIKE ? OR email LIKE ? OR phone LIKE ? OR area LIKE ?)");
    const like = `%${q}%`;
    args.push(like, like, like, like, like);
  }
  args.push(Math.max(1, Math.min(Number(limit) || 500, 100000)));
  const sql = `SELECT * FROM orders ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`;
  const { results } = await db.prepare(sql).bind(...args).all();
  return results.map(hydrate);
}

export async function countsByStatus(db) {
  const out = { pending: 0, approved: 0, rejected: 0, all: 0 };
  const { results } = await db.prepare("SELECT status, COUNT(*) AS n FROM orders GROUP BY status").all();
  for (const r of results) { out[r.status] = r.n; out.all += r.n; }
  return out;
}

export async function setStatus(db, orderNo, status, decisionNote) {
  await db.prepare("UPDATE orders SET status = ?, reviewed_at = ?, decision_note = ? WHERE order_no = ?")
    .bind(status, status === "pending" ? null : now(), decisionNote || null, orderNo).run();
  return getByOrderNo(db, orderNo);
}

export async function setInternalNote(db, orderNo, note) {
  await db.prepare("UPDATE orders SET internal_note = ? WHERE order_no = ?").bind(note || null, orderNo).run();
  return getByOrderNo(db, orderNo);
}

/**
 * Fixed-window rate limit stored in D1. Returns true if the request is allowed.
 * One atomic upsert per call; expired rows are cleaned up occasionally.
 */
export async function rateLimit(db, key, max, windowMs) {
  const t = Date.now();
  const row = await db.prepare(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count    = CASE WHEN rate_limits.reset_at < ?3 THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at < ?3 THEN ?2 ELSE rate_limits.reset_at END
     RETURNING count`
  ).bind(key, t + windowMs, t).first();
  if (Math.random() < 0.02) await db.prepare("DELETE FROM rate_limits WHERE reset_at < ?").bind(t).run();
  return row.count <= max;
}
