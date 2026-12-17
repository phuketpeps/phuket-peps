/*
 * Phuket Peptides — Cloudflare Worker (replaces the old Node/Express server.js)
 *
 * Static files in /public are served by Cloudflare directly (see wrangler.jsonc "assets").
 * This Worker only handles /api/*:
 *   POST /api/orders                     place an order (validated, prices from catalog.js)
 *   GET  /api/orders/:no?t=token         customer's own order status
 *   POST /api/admin/login | logout       admin session
 *   GET  /api/admin/session
 *   GET  /api/admin/orders?status=&q=    list + counts
 *   POST /api/admin/orders/:no/decision  approve / reject / back to pending
 *   POST /api/admin/orders/:no/note      internal note
 *   GET  /api/admin/orders.csv           export
 *
 * Bindings: DB (D1). Secrets: ADMIN_PASSWORD, SESSION_SECRET, optional RESEND_API_KEY. Vars: MAIL_FROM, ADMIN_NOTIFY_EMAIL.
 */
import * as db from "./db.js";
import * as auth from "./auth.js";
import * as mail from "./mail.js";
import { validateOrder, validateContact } from "./validate.js";

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY"
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY_HEADERS, ...extra }
  });
}
const error = (status, message) => json({ error: message }, status);

async function readJson(request) {
  if (!(request.headers.get("Content-Type") || "").includes("application/json")) return null;
  const text = await request.text();
  if (text.length > 20000) return null;
  try { return JSON.parse(text); } catch { return null; }
}

const statusUrl = (origin, o) => `${origin}/order.html?no=${encodeURIComponent(o.order_no)}&t=${encodeURIComponent(o.token)}`;

// What the customer may see about their own order (no IP, internal notes, etc.)
function publicView(env, o) {
  return {
    orderNo: o.order_no, status: o.status, createdAt: o.created_at, reviewedAt: o.reviewed_at,
    decisionNote: o.status === "rejected" ? o.decision_note : null,
    paymentLink: o.status === "approved" || o.status === "payment_sent" ? o.payment_link : null,
    fulfillment: o.status === "approved" ? o.fulfillment || "to_be_shipped" : null,
    shippedAt: o.status === "approved" ? o.shipped_at : null,
    deliveredAt: o.status === "approved" ? o.delivered_at : null,
    name: o.name, email: o.email, phone: o.phone, area: o.area, address: o.address, notes: o.notes,
    items: o.items, subtotal: o.subtotal,
    emailEnabled: mail.mailEnabled(env)
  };
}

const ip = (request) => request.headers.get("CF-Connecting-IP") || "unknown";

async function handleApi(request, env, ctx, url) {
  const path = url.pathname;
  await db.ensureSchema(env.DB);
  const method = request.method;
  const secure = url.protocol === "https:";

  // ---------- customer ----------
  if (path === "/api/orders" && method === "POST") {
    if (!(await db.rateLimit(env.DB, `order:${ip(request)}`, 10, 60 * 60 * 1000)))
      return error(429, "Too many orders from this connection. Please use the contact form on our home page.");
    const body = await readJson(request);
    const { order, error: msg } = validateOrder(body);
    if (msg) return error(400, msg);
    let saved;
    try {
      saved = await db.createOrder(env.DB, { ...order, ip: ip(request), userAgent: (request.headers.get("User-Agent") || "").slice(0, 300) });
    } catch (err) {
      console.error("Order save failed:", err.message);
      return error(500, "We couldn't save your order. Please try again, or use the contact form on our home page.");
    }
    console.log(`NEW ORDER ${saved.order_no} ฿${saved.subtotal} ${saved.area}`);
    // Emails run after the response is sent; a mail problem never loses an order.
    ctx.waitUntil(mail.orderReceived(env, saved, statusUrl(url.origin, saved)));
    ctx.waitUntil(mail.adminNewOrder(env, saved, `${url.origin}/admin.html#${saved.order_no}`));
    return json({ orderNo: saved.order_no, token: saved.token }, 201);
  }

  if (path === "/api/contact" && method === "POST") {
    const { contact, spam, error: msg } = validateContact(await readJson(request));
    if (spam) return json({ ok: true }); // honeypot: pretend it worked
    if (msg) return error(400, msg);
    // Count only valid messages, so typos don't lock anyone out.
    if (!(await db.rateLimit(env.DB, `contact:${ip(request)}`, 5, 60 * 60 * 1000)))
      return error(429, "Too many messages from this connection. Please try again later.");
    if (!mail.mailEnabled(env) || !env.ADMIN_NOTIFY_EMAIL) return error(503, "Messages can't be sent right now. Please try again later.");
    const sent = await mail.contactMessage(env, contact);
    if (!sent) return error(502, "Your message couldn't be sent. Please try again shortly.");
    console.log(`CONTACT from ${contact.email}`);
    return json({ ok: true });
  }

  let m = path.match(/^\/api\/orders\/([^/]+)$/);
  if (m && method === "GET") {
    if (!(await db.rateLimit(env.DB, `status:${ip(request)}`, 120, 15 * 60 * 1000))) return error(429, "Too many requests.");
    const o = await db.getByOrderNo(env.DB, decodeURIComponent(m[1]));
    const t = url.searchParams.get("t");
    // Same answer for "not found" and "wrong token", so order numbers can't be probed.
    if (!o || !t || t !== o.token) return error(404, "Order not found.");
    return json(publicView(env, o));
  }

  // ---------- admin: session ----------
  if (path === "/api/admin/login" && method === "POST") {
    if (!auth.authEnabled(env)) return error(503, "Admin is disabled: set the ADMIN_PASSWORD (12+ characters) and SESSION_SECRET secrets.");
    if (!(await db.rateLimit(env.DB, `login:${ip(request)}`, 8, 15 * 60 * 1000)))
      return error(429, "Too many login attempts. Try again in 15 minutes.");
    const body = await readJson(request);
    if (!(await auth.checkPassword(env, body?.password || ""))) return error(401, "Wrong password.");
    return json({ ok: true }, 200, { "Set-Cookie": await auth.sessionCookie(env, secure) });
  }
  if (path === "/api/admin/logout" && method === "POST") return json({ ok: true }, 200, { "Set-Cookie": auth.clearCookie(secure) });
  if (path === "/api/admin/session" && method === "GET")
    return json({ authed: await auth.isAuthed(env, request), enabled: auth.authEnabled(env) });

  // ---------- admin: everything below requires a session ----------
  if (path.startsWith("/api/admin/")) {
    if (!(await auth.isAuthed(env, request))) return error(401, "Not signed in.");

    if (path === "/api/admin/orders" && method === "GET") {
      const status = url.searchParams.get("status") || "pending";
      const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
      const [counts, orders] = await Promise.all([db.countsByStatus(env.DB), db.listOrders(env.DB, { status, q })]);
      return json({ counts, orders });
    }

    if (path === "/api/admin/orders.csv" && method === "GET") {
      const status = url.searchParams.get("status") || "all";
      const rows = await db.listOrders(env.DB, { status, limit: 100000 });
      // Prefix cells starting with = + - @ so spreadsheets don't run them as formulas.
      const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
      const header = ["order_no", "created_at", "status", "name", "email", "phone", "area", "address", "items", "subtotal_thb", "notes", "decision_note", "internal_note", "reviewed_at", "delivery_status", "shipped_at", "delivered_at"];
      const lines = rows.map((o) => [o.order_no, o.created_at, o.status, o.name, o.email, o.phone, o.area, o.address,
        o.items.map((i) => `${i.quantity}x ${i.name} ${i.label}`).join("; "), o.subtotal, o.notes, o.decision_note, o.internal_note, o.reviewed_at, o.fulfillment, o.shipped_at, o.delivered_at].map(cell).join(","));
      return new Response("﻿" + [header.join(","), ...lines].join("\r\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", ...SECURITY_HEADERS,
          "Content-Disposition": `attachment; filename="orders-${status.replace(/[^a-z_]/g, "")}.csv"`
        }
      });
    }

    m = path.match(/^\/api\/admin\/orders\/([^/]+)\/(decision|note|fulfillment)$/);
    if (m && method === "POST") {
      const o = await db.getByOrderNo(env.DB, decodeURIComponent(m[1]));
      if (!o) return error(404, "Order not found.");
      const body = (await readJson(request)) || {};
      if (m[2] === "fulfillment") {
        if (!db.FULFILLMENT.includes(body.fulfillment)) return error(400, "Invalid delivery status.");
        if (o.status !== "approved") return error(409, "Only approved orders have a delivery status.");
        console.log(`ORDER ${o.order_no}: delivery ${o.fulfillment} -> ${body.fulfillment}`);
        return json({ order: await db.setFulfillment(env.DB, o.order_no, body.fulfillment) });
      }
      if (m[2] === "note") return json({ order: await db.setInternalNote(env.DB, o.order_no, String(body.note || "").slice(0, 2000)) });

      const decision = body.decision;
      if (!["approved", "rejected", "pending"].includes(decision)) return error(400, "Invalid decision.");
      const note = String(body.note || "").trim().slice(0, 500);
      const updated = await db.setStatus(env.DB, o.order_no, decision, decision === "rejected" ? note : null);
      console.log(`ORDER ${o.order_no}: ${o.status} -> ${decision}`);
      let emailed = false;
      if (decision === "rejected" && body.notify) emailed = await mail.orderRejected(env, updated, statusUrl(url.origin, updated));
      // decision === "approved": the payment step hooks in here later.
      return json({ order: updated, emailed });
    }
  }

  return error(404, "Not found.");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, ctx, url);
      } catch (err) {
        console.error("API error:", err.stack || err.message);
        return error(500, "Something went wrong on our side. Please try again.");
      }
    }
    // Anything that isn't a static file or an API route: friendly 404 page
    const page = await env.ASSETS.fetch(new Request(new URL("/404.html", url)));
    return new Response(page.body, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", ...SECURITY_HEADERS } });
  }
};
