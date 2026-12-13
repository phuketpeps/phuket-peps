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

/*
 * Schema upgrades for databases created before a column existed. Runs once per Worker instance;
 * ADD COLUMN is idempotent here because "duplicate column" errors are ignored.
 */
const ADDED_COLUMNS = [
  ["fulfillment", "TEXT"],   // NULL until approved, then to_be_shipped | shipped | delivered
  ["shipped_at", "TEXT"],
  ["delivered_at", "TEXT"]
];
let schemaReady = null;
export function ensureSchema(db) {
  schemaReady ??= (async () => {
    const { results } = await db.prepare("PRAGMA table_info(orders)").all();
    const have = new Set(results.map((c) => c.name));
    for (const [name, type] of ADDED_COLUMNS) {
      if (have.has(name)) continue;
      try { await db.prepare(`ALTER TABLE orders ADD COLUMN ${name} ${type}`).run(); }
      catch (err) { if (!/duplicate column/i.test(err.message)) throw err; }
    }
  })().catch((err) => { schemaReady = null; throw err; });
  return schemaReady;
}

export const FULFILLMENT = ["to_be_shipped", "shipped", "delivered"];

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
  // "approved" is the to-do list (approved, not yet delivered); "delivered" is its own category.
  if (status === "approved") where.push("status = 'approved' AND COALESCE(fulfillment, '') <> 'delivered'");
  else if (status === "delivered") where.push("status = 'approved' AND fulfillment = 'delivered'");
  else if (status && status !== "all") { where.push("status = ?"); args.push(status); }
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
  const out = { pending: 0, approved: 0, delivered: 0, rejected: 0, all: 0 };
  const { results } = await db.prepare(
    `SELECT CASE WHEN status = 'approved' AND fulfillment = 'delivered' THEN 'delivered' ELSE status END AS s, COUNT(*) AS n
     FROM orders GROUP BY s`).all();
  for (const r of results) { out[r.s] = (out[r.s] || 0) + r.n; out.all += r.n; }
  return out;
}

export async function setStatus(db, orderNo, status, decisionNote) {
  // Approving starts delivery tracking at "to be shipped"; any other decision clears it.
  await db.prepare(
    `UPDATE orders SET status = ?1, reviewed_at = ?2, decision_note = ?3,
       fulfillment  = CASE WHEN ?1 = 'approved' THEN COALESCE(fulfillment, 'to_be_shipped') ELSE NULL END,
       shipped_at   = CASE WHEN ?1 = 'approved' THEN shipped_at ELSE NULL END,
       delivered_at = CASE WHEN ?1 = 'approved' THEN delivered_at ELSE NULL END
     WHERE order_no = ?4`
  ).bind(status, status === "pending" ? null : now(), decisionNote || null, orderNo).run();
  return getByOrderNo(db, orderNo);
}

export async function setFulfillment(db, orderNo, f) {
  const t = now();
  // shipped_at / delivered_at record when each step happened; moving back a step clears the later one.
  await db.prepare(
    `UPDATE orders SET fulfillment = ?1,
       shipped_at   = CASE WHEN ?1 = 'to_be_shipped' THEN NULL ELSE COALESCE(shipped_at, ?2) END,
       delivered_at = CASE WHEN ?1 = 'delivered' THEN COALESCE(delivered_at, ?2) ELSE NULL END
     WHERE order_no = ?3 AND status = 'approved'`
  ).bind(f, t, orderNo).run();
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
