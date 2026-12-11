/*
 * Optional email. If SMTP_HOST is not set, emails are skipped (logged only) and the site still works.
 * Any SMTP provider works: Google Workspace, Zoho, Brevo, Mailgun, Amazon SES, etc.
 */
const nodemailer = require("nodemailer");

const enabled = Boolean(process.env.SMTP_HOST);
const transport = enabled
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
    })
  : null;
const FROM = process.env.MAIL_FROM || "Phuket Peptides <orders@phuketpeptides.com>";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const thb = (n) => "฿" + Number(n).toLocaleString("en-US");

function itemsTable(order) {
  const rows = order.items.map((i) =>
    `<tr><td style="padding:6px 0">${esc(i.name)} — ${esc(i.label)} × ${i.quantity}</td><td style="padding:6px 0;text-align:right">${thb(i.price * i.quantity)}</td></tr>`).join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}
    <tr><td style="padding:8px 0;border-top:1px solid #ddd"><strong>Total (excl. delivery)</strong></td>
    <td style="padding:8px 0;border-top:1px solid #ddd;text-align:right"><strong>${thb(order.subtotal)}</strong></td></tr></table>`;
}

async function send(to, subject, html) {
  if (!enabled) {
    console.log(`[mail disabled] would send "${subject}" to ${to}`);
    return false;
  }
  try {
    await transport.sendMail({ from: FROM, to, subject, html });
    return true;
  } catch (err) {
    console.error("Email failed:", subject, to, err.message);
    return false;
  }
}

function orderReceived(order, statusUrl) {
  return send(order.email, `Order ${order.order_no} received — under review`, `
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

function orderRejected(order, statusUrl) {
  return send(order.email, `Update on your order ${order.order_no}`, `
    <div style="font-family:Arial,sans-serif;max-width:560px;color:#0f1f2a">
      <p>Hello ${esc(order.name)},</p>
      <p>Unfortunately we can't fulfil your order <strong>${esc(order.order_no)}</strong>. No payment was taken.</p>
      ${order.decision_note ? `<p>Reason: ${esc(order.decision_note)}</p>` : ""}
      <p>If you have questions, reply to this email or message us on LINE.</p>
      <p><a href="${esc(statusUrl)}" style="color:#0e7c86">View order</a></p>
    </div>`);
}

function adminNewOrder(order, adminUrl) {
  const to = process.env.ADMIN_NOTIFY_EMAIL;
  if (!to) return Promise.resolve(false);
  return send(to, `New order ${order.order_no} — ${thb(order.subtotal)} — ${order.area}`, `
    <div style="font-family:Arial,sans-serif;max-width:560px">
      <p><strong>${esc(order.name)}</strong> · ${esc(order.phone)} · ${esc(order.email)}<br>${esc(order.area)} — ${esc(order.address)}</p>
      ${itemsTable(order)}
      ${order.notes ? `<p>Notes: ${esc(order.notes)}</p>` : ""}
      <p><a href="${esc(adminUrl)}">Review in admin</a></p>
    </div>`);
}

module.exports = { enabled, orderReceived, orderRejected, adminNewOrder };
