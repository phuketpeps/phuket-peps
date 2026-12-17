/*
 * Optional email through Resend's HTTP API (Workers can't use SMTP libraries).
 * Set RESEND_API_KEY (secret) and MAIL_FROM (an address on a domain verified in Resend) to enable.
 * Without them, emails are skipped and only logged.
 */
export const mailEnabled = (env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const thb = (n) => "฿" + Number(n).toLocaleString("en-US");

const bacCount = (order) => order.items.reduce((n, i) => n + i.quantity, 0); // one free bac water per vial

function itemsTable(order) {
  const rows = order.items.map((i) =>
    `<tr><td style="padding:6px 0">${esc(i.name)} — ${esc(i.label)} × ${i.quantity}</td><td style="padding:6px 0;text-align:right">${thb(i.price * i.quantity)}</td></tr>`).join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}
    <tr><td style="padding:6px 0;color:#0e7c86">Bacteriostatic water (${bacCount(order)} vial${bacCount(order) === 1 ? "" : "s"})</td><td style="padding:6px 0;text-align:right;color:#0e7c86">Free</td></tr>
    <tr><td style="padding:8px 0;border-top:1px solid #ddd"><strong>Total (excl. delivery)</strong></td>
    <td style="padding:8px 0;border-top:1px solid #ddd;text-align:right"><strong>${thb(order.subtotal)}</strong></td></tr></table>`;
}

async function send(env, to, subject, html, replyTo) {
  if (!mailEnabled(env)) {
    console.log(`[mail disabled] would send "${subject}" to ${to}`);
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) })
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return true;
  } catch (err) {
    console.error("Email failed:", subject, err.message);
    return false;
  }
}

export function orderReceived(env, order, statusUrl) {
  return send(env, order.email, `Order ${order.order_no} received — under review`, `
    <div style="font-family:Arial,sans-serif;max-width:560px;color:#0f1f2a">
      <h2 style="color:#0e7c86">Thank you, ${esc(order.name)}.</h2>
      <p>We've received your order <strong>${esc(order.order_no)}</strong>. <strong>No payment has been taken.</strong></p>
      <p>Our team will review it shortly. Once approved, we'll send you a secure payment link. After payment, a rider delivers to you in Phuket. The delivery fee is paid to the rider in cash on arrival.</p>
      ${itemsTable(order)}
      <p style="margin-top:16px">Delivery to: ${esc(order.area)} — ${esc(order.address)}<br>Phone: ${esc(order.phone)}</p>
      <p><a href="${esc(statusUrl)}" style="color:#0e7c86">Check your order status</a></p>
      <p style="font-size:12px;color:#6b7c87">All products are for laboratory research use only.</p>
    </div>`);
}

export function orderRejected(env, order, statusUrl) {
  return send(env, order.email, `Update on your order ${order.order_no}`, `
    <div style="font-family:Arial,sans-serif;max-width:560px;color:#0f1f2a">
      <p>Hello ${esc(order.name)},</p>
      <p>Unfortunately we can't fulfil your order <strong>${esc(order.order_no)}</strong>. No payment was taken.</p>
      ${order.decision_note ? `<p>Reason: ${esc(order.decision_note)}</p>` : ""}
      <p>If you have questions, use the contact form on <a href="${esc(new URL(statusUrl).origin)}/#contact" style="color:#0e7c86">our website</a>.</p>
      <p><a href="${esc(statusUrl)}" style="color:#0e7c86">View order</a></p>
    </div>`);
}

// Contact form message to the order inbox. Reply-To is the sender, so "Reply" in Gmail answers them.
export function contactMessage(env, c) {
  if (!env.ADMIN_NOTIFY_EMAIL) return Promise.resolve(false);
  return send(env, env.ADMIN_NOTIFY_EMAIL, `Contact form: ${c.name.replace(/[\r\n]+/g, " ")}`, `
    <div style="font-family:Arial,sans-serif;max-width:560px">
      <p><strong>${esc(c.name)}</strong> &lt;${esc(c.email)}&gt;</p>
      <p style="white-space:pre-wrap">${esc(c.message)}</p>
      <p style="font-size:12px;color:#6b7c87">Sent from the contact form. Reply to this email to answer ${esc(c.name)}.</p>
    </div>`, c.email);
}

export function adminNewOrder(env, order, adminUrl) {
  if (!env.ADMIN_NOTIFY_EMAIL) return Promise.resolve(false);
  return send(env, env.ADMIN_NOTIFY_EMAIL, `New order ${order.order_no} — ${thb(order.subtotal)} — ${order.area}`, `
    <div style="font-family:Arial,sans-serif;max-width:560px">
      <p><strong>${esc(order.name)}</strong> · ${esc(order.phone)} · ${esc(order.email)}<br>${esc(order.area)} — ${esc(order.address)}</p>
      ${itemsTable(order)}
      ${order.notes ? `<p>Notes: ${esc(order.notes)}</p>` : ""}
      <p><a href="${esc(adminUrl)}">Review in admin</a></p>
    </div>`);
}
