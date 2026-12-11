/*
 * Phuket Peptides — server
 *
 * Customer flow:  cart -> /checkout.html (details) -> POST /api/orders -> /order.html?no=..&t=.. (status page)
 *                 No payment is taken on the site. Approved orders get a payment link later (pipeline TBD).
 * Admin:          /admin.html — password login, list/filter/search orders, approve / reject / reopen, CSV export.
 *
 * Env vars: see .env.example
 */
require("dotenv").config({ quiet: true });
const path = require("path");
const express = require("express");
const db = require("./lib/db");
const auth = require("./lib/auth");
const mail = require("./lib/mail");
const { validateOrder } = require("./lib/validate");

const PORT = process.env.PORT || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const SECURE_COOKIES = PUBLIC_URL.startsWith("https://");

const app = express();
app.disable("x-powered-by");
// Behind a host's reverse proxy (Render, Railway, Nginx...) this makes req.ip the real client IP.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY"
  });
  next();
});
app.use(express.json({ limit: "20kb" }));

// ---------- tiny in-memory rate limiter ----------
function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (v.reset < t) hits.delete(k); }, windowMs).unref();
  return (req, res, next) => {
    const t = Date.now();
    const h = hits.get(req.ip);
    if (!h || h.reset < t) { hits.set(req.ip, { n: 1, reset: t + windowMs }); return next(); }
    if (++h.n > max) return res.status(429).json({ error: message });
    next();
  };
}

const statusUrl = (o) => `${PUBLIC_URL}/order.html?no=${encodeURIComponent(o.order_no)}&t=${encodeURIComponent(o.token)}`;

// What the customer is allowed to see about their own order (no IP, internal notes, etc.)
function publicView(o) {
  return {
    orderNo: o.order_no, status: o.status, createdAt: o.created_at, reviewedAt: o.reviewed_at,
    decisionNote: o.status === "rejected" ? o.decision_note : null,
    paymentLink: o.status === "approved" || o.status === "payment_sent" ? o.payment_link : null,
    name: o.name, email: o.email, phone: o.phone, area: o.area, address: o.address, notes: o.notes,
    items: o.items, subtotal: o.subtotal,
    emailEnabled: mail.enabled
  };
}

// ---------- customer API ----------
app.post("/api/orders",
  rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: "Too many orders from this connection. Please message us on LINE." }),
  async (req, res) => {
    const { order, error } = validateOrder(req.body);
    if (error) return res.status(400).json({ error });
    let saved;
    try {
      saved = db.createOrder({ ...order, ip: req.ip, userAgent: String(req.headers["user-agent"] || "").slice(0, 300) });
    } catch (err) {
      console.error("Order save failed:", err);
      return res.status(500).json({ error: "We couldn't save your order. Please try again or message us on LINE." });
    }
    console.log(`NEW ORDER ${saved.order_no} ฿${saved.subtotal} ${saved.area} ${saved.phone}`);
    // Emails are fire-and-forget: a mail problem must never lose an order.
    mail.orderReceived(saved, statusUrl(saved));
    mail.adminNewOrder(saved, `${PUBLIC_URL}/admin.html#${saved.order_no}`);
    res.status(201).json({ orderNo: saved.order_no, token: saved.token });
  });

app.get("/api/orders/:no",
  rateLimit({ windowMs: 15 * 60 * 1000, max: 120, message: "Too many requests." }),
  (req, res) => {
    const o = db.getByOrderNo(String(req.params.no));
    // Same response for "not found" and "wrong token" so order numbers can't be probed.
    if (!o || typeof req.query.t !== "string" || req.query.t !== o.token) return res.status(404).json({ error: "Order not found." });
    res.set("Cache-Control", "no-store").json(publicView(o));
  });

// ---------- admin API ----------
app.post("/api/admin/login",
  rateLimit({ windowMs: 15 * 60 * 1000, max: 8, message: "Too many login attempts. Try again in 15 minutes." }),
  (req, res) => {
    if (!auth.enabled) return res.status(503).json({ error: "Admin is disabled: set ADMIN_PASSWORD (12+ characters) on the server." });
    if (!auth.checkPassword(req.body?.password || "")) return res.status(401).json({ error: "Wrong password." });
    auth.issue(res, SECURE_COOKIES);
    res.json({ ok: true });
  });

app.post("/api/admin/logout", (req, res) => { auth.clear(res); res.json({ ok: true }); });
app.get("/api/admin/session", (req, res) => res.json({ authed: auth.isAuthed(req), enabled: auth.enabled }));

const admin = express.Router();
admin.use(auth.requireAdmin, (req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

admin.get("/orders", (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : "pending";
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  res.json({ counts: db.countsByStatus(), orders: db.listOrders({ status, q }) });
});

admin.post("/orders/:no/decision", async (req, res) => {
  const o = db.getByOrderNo(String(req.params.no));
  if (!o) return res.status(404).json({ error: "Order not found." });
  const decision = req.body?.decision;
  if (!["approved", "rejected", "pending"].includes(decision)) return res.status(400).json({ error: "Invalid decision." });
  const note = String(req.body?.note || "").trim().slice(0, 500);
  const updated = db.setStatus(o.order_no, decision, decision === "rejected" ? note : null);
  console.log(`ORDER ${o.order_no}: ${o.status} -> ${decision}`);
  let emailed = false;
  if (decision === "rejected" && req.body?.notify) emailed = await mail.orderRejected(updated, statusUrl(updated));
  // decision === "approved": payment-link pipeline hooks in here later.
  res.json({ order: updated, emailed });
});

admin.post("/orders/:no/note", (req, res) => {
  const o = db.getByOrderNo(String(req.params.no));
  if (!o) return res.status(404).json({ error: "Order not found." });
  res.json({ order: db.setInternalNote(o.order_no, String(req.body?.note || "").slice(0, 2000)) });
});

admin.get("/orders.csv", (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : "all";
  const rows = db.listOrders({ status, limit: 100000 });
  // Prefix cells starting with = + - @ so spreadsheets don't execute them as formulas.
  const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const header = ["order_no", "created_at", "status", "name", "email", "phone", "area", "address", "items", "subtotal_thb", "notes", "decision_note", "internal_note", "reviewed_at"];
  const lines = rows.map((o) => [o.order_no, o.created_at, o.status, o.name, o.email, o.phone, o.area, o.address,
    o.items.map((i) => `${i.quantity}x ${i.name} ${i.label}`).join("; "), o.subtotal, o.notes, o.decision_note, o.internal_note, o.reviewed_at].map(cell).join(","));
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="orders-${status}.csv"` });
  res.send("﻿" + [header.join(","), ...lines].join("\r\n"));
});

app.use("/api/admin", admin);
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

app.listen(PORT, () => {
  console.log(`Phuket Peptides running on ${PUBLIC_URL}`);
  console.log(`Orders database: ${db.DATA_DIR}/orders.db`);
  console.log(auth.enabled ? `Admin: ${PUBLIC_URL}/admin` : "Admin DISABLED: set ADMIN_PASSWORD (12+ characters) in .env");
  if (!mail.enabled) console.log("Email disabled: set SMTP_HOST etc. in .env to send confirmations.");
});
