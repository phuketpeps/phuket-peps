/* Shared cart + formatting helpers (index, checkout). Requires catalog.js first. */
(function () {
  const KEY = "pp_cart_v1";
  const index = {};
  window.CATALOG.forEach((p) => p.variants.forEach((v) => (index[v.sku] = { product: p, variant: v })));

  function read() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY)) || {};
      return Object.fromEntries(Object.entries(raw).filter(([sku, q]) => index[sku] && Number.isInteger(q) && q > 0));
    } catch (e) { return {}; }
  }
  function write(cart) { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  window.PP = {
    index,
    read,
    write,
    clear: () => write({}),
    lines: (cart) => Object.entries(cart).map(([sku, quantity]) => ({ sku, quantity, ...index[sku] })),
    subtotal: (cart) => Object.entries(cart).reduce((s, [sku, q]) => s + index[sku].variant.price * q, 0),
    count: (cart) => Object.values(cart).reduce((s, q) => s + q, 0),
    fmt: (n) => "฿" + Number(n).toLocaleString("en-US"),
    // One free vial of bacteriostatic water per peptide vial
    bacLabel: (vials) => `Bacteriostatic water (${vials} vial${vials === 1 ? "" : "s"})`,
    esc,
    // Same rules as lib/validate.js on the server
    normalizePhone(raw) {
      let d = String(raw || "").trim().replace(/[\s\-().]/g, "");
      if (d.startsWith("00")) d = "+" + d.slice(2);
      if (/^0\d{8,9}$/.test(d)) return "+66" + d.slice(1);
      if (/^\+\d{8,15}$/.test(d)) return d;
      return null;
    },
    normalizeEmail(raw) {
      const e = String(raw || "").trim().toLowerCase();
      return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
    }
  };
})();
