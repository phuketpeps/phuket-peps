-- Orders (same columns as the original SQLite version)
CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no        TEXT NOT NULL UNIQUE,
  token           TEXT NOT NULL,                     -- secret for the customer's status link
  status          TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected (later: payment_sent, paid, delivered)
  created_at      TEXT NOT NULL,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL,
  phone           TEXT NOT NULL,                     -- normalised, e.g. +66812345678
  area            TEXT NOT NULL,
  address         TEXT NOT NULL,
  notes           TEXT,
  items_json      TEXT NOT NULL,                     -- [{sku,name,label,price,quantity}] frozen at order time
  subtotal        INTEGER NOT NULL,                  -- THB
  ip              TEXT,
  user_agent      TEXT,
  reviewed_at     TEXT,
  decision_note   TEXT,                              -- reason shown to the customer on rejection
  internal_note   TEXT,                              -- admin-only
  payment_link    TEXT,                              -- reserved for the payment step
  payment_sent_at TEXT,
  paid_at         TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);

-- Fixed-window rate limiting (orders, logins, status lookups)
CREATE TABLE IF NOT EXISTS rate_limits (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL          -- epoch ms
);
