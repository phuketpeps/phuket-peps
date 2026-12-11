/* Input validation shared by the order endpoint. The browser runs the same phone/email rules (public/js/checkout.js). */
const { CATALOG } = require("../public/js/catalog.js");

const SKUS = {};
CATALOG.forEach((p) => p.variants.forEach((v) => (SKUS[v.sku] = { product: p, variant: v })));

// Phuket delivery areas offered in the checkout dropdown (keep in sync with checkout.html).
const AREAS = [
  "Patong", "Kata", "Karon", "Rawai", "Nai Harn", "Chalong", "Phuket Town", "Kathu",
  "Bang Tao / Laguna", "Surin", "Kamala", "Thalang", "Mai Khao / Airport", "Other (Phuket)"
];

// Thai (0XXXXXXXXX / +66...) or international (+country code, 8–15 digits).
function normalizePhone(raw) {
  let d = String(raw || "").trim().replace(/[\s\-().]/g, "");
  if (d.startsWith("00")) d = "+" + d.slice(2);
  if (/^0\d{8,9}$/.test(d)) return "+66" + d.slice(1);
  if (/^\+\d{8,15}$/.test(d)) return d;
  return null;
}

function normalizeEmail(raw) {
  const e = String(raw || "").trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
}

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);

/** Returns { order } or { error } */
function validateOrder(body) {
  if (!body || typeof body !== "object") return { error: "Invalid request." };
  if (body.website) return { error: "Invalid request." }; // honeypot field — bots fill it, humans never see it
  if (body.researchConfirmed !== true) return { error: "Please confirm the research-use statement." };

  const name = clean(body.name, 100);
  if (name.length < 2) return { error: "Please enter your full name." };
  const email = normalizeEmail(body.email);
  if (!email) return { error: "Please enter a valid email address." };
  const phone = normalizePhone(body.phone);
  if (!phone) return { error: "Please enter a valid phone number." };
  const area = clean(body.area, 60);
  if (!AREAS.includes(area)) return { error: "Please choose your delivery area." };
  const address = clean(body.address, 500);
  if (address.length < 5) return { error: "Please enter your delivery address." };
  const notes = clean(body.notes, 1000);

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length) return { error: "Your cart is empty." };
  if (rawItems.length > 20) return { error: "Invalid cart." };
  const merged = {};
  for (const it of rawItems) {
    const entry = SKUS[it?.sku];
    const qty = Number.parseInt(it?.quantity, 10);
    if (!entry || !(qty >= 1 && qty <= 20)) return { error: "Your cart contains an invalid item. Please refresh the page." };
    merged[it.sku] = (merged[it.sku] || 0) + qty;
  }
  const items = Object.entries(merged).map(([sku, quantity]) => {
    const { product, variant } = SKUS[sku];
    return { sku, name: product.name, label: variant.label, price: variant.price, quantity };
  });
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);

  return { order: { name, email, phone, area, address, notes, items, subtotal } };
}

module.exports = { validateOrder, normalizePhone, normalizeEmail, AREAS };
