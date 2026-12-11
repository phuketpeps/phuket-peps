/*
 * Order storage — SQLite via Node's built-in node:sqlite (Node >= 22.13, no native build needed).
 * The database file lives in DATA_DIR (default ./data). Back this folder up; it is your order book.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, "orders.db"));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS orders (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no        TEXT NOT NULL UNIQUE,
    token           TEXT NOT NULL,              -- secret for the customer's status link
    status          TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected (later: payment_sent, paid, delivered)
    created_at      TEXT NOT NULL,
    name            TEXT NOT NULL,
    email           TEXT NOT NULL,
    phone           TEXT NOT NULL,              -- normalised, e.g. +66812345678
    area            TEXT NOT NULL,
    address         TEXT NOT NULL,
    notes           TEXT,
    items_json      TEXT NOT NULL,              -- [{sku,name,label,price,quantity}] — prices frozen at order time
    subtotal        INTEGER NOT NULL,           -- THB
    ip              TEXT,
    user_agent      TEXT,
    reviewed_at     TEXT,
    decision_note   TEXT,                       -- reason shown to customer on rejection
    internal_note   TEXT,                       -- admin-only
    payment_link    TEXT,                       -- reserved for the payment-link pipeline
    payment_sent_at TEXT,
    paid_at         TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);
`);

const now = () => new Date().toISOString();

function newOrderNo() {
  // PP-YYMMDD-XXXX, unambiguous characters only
  const d = new Date();
  const ymd = d.getFullYear().toString().slice(2) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(4);
  const suffix = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `PP-${ymd}-${suffix}`;
}

const insertStmt = db.prepare(`
  INSERT INTO orders (order_no, token, status, created_at, name, email, phone, area, address, notes, items_json, subtotal, ip, user_agent)
  VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

function createOrder(o) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const orderNo = newOrderNo();
    const token = crypto.randomBytes(18).toString("base64url");
    try {
      insertStmt.run(orderNo, token, now(), o.name, o.email, o.phone, o.area, o.address, o.notes || null,
        JSON.stringify(o.items), o.subtotal, o.ip || null, o.userAgent || null);
      return getByOrderNo(orderNo);
    } catch (err) {
      if (!String(err.message).includes("UNIQUE")) throw err; // retry only on order_no collision
    }
  }
  throw new Error("Could not allocate order number");
}

function hydrate(row) {
  if (!row) return null;
  return { ...row, items: JSON.parse(row.items_json) };
}

const byNoStmt = db.prepare("SELECT * FROM orders WHERE order_no = ?");
function getByOrderNo(orderNo) {
  return hydrate(byNoStmt.get(orderNo));
}

function listOrders({ status, q, limit = 500 } = {}) {
  const where = [];
  const args = [];
  if (status && status !== "all") { where.push("status = ?"); args.push(status); }
  if (q) {
    where.push("(order_no LIKE ? OR name LIKE ? OR email LIKE ? OR phone LIKE ? OR area LIKE ?)");
    const like = `%${q}%`;
    args.push(like, like, like, like, like);
  }
  const sql = `SELECT * FROM orders ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ${Number(limit) | 0}`;
  return db.prepare(sql).all(...args).map(hydrate);
}

function countsByStatus() {
  const out = { pending: 0, approved: 0, rejected: 0, all: 0 };
  for (const r of db.prepare("SELECT status, COUNT(*) AS n FROM orders GROUP BY status").all()) {
    out[r.status] = r.n;
    out.all += r.n;
  }
  return out;
}

const setStatusStmt = db.prepare("UPDATE orders SET status = ?, reviewed_at = ?, decision_note = ? WHERE order_no = ?");
function setStatus(orderNo, status, decisionNote) {
  setStatusStmt.run(status, status === "pending" ? null : now(), decisionNote || null, orderNo);
  return getByOrderNo(orderNo);
}

const setNoteStmt = db.prepare("UPDATE orders SET internal_note = ? WHERE order_no = ?");
function setInternalNote(orderNo, note) {
  setNoteStmt.run(note || null, orderNo);
  return getByOrderNo(orderNo);
}

module.exports = { createOrder, getByOrderNo, listOrders, countsByStatus, setStatus, setInternalNote, DATA_DIR };
