(function () {
  const { PP } = window;
  const $ = (id) => document.getElementById(id);
  const form = $("orderForm");
  const DRAFT_KEY = "pp_checkout_draft";
  const FIELDS = ["name", "email", "phone", "area", "address", "notes"];
  let cart = PP.read();

  // ---------- summary ----------
  function renderSummary() {
    const lines = PP.lines(cart);
    const empty = lines.length === 0;
    document.querySelector(".checkout-grid").hidden = empty;
    $("emptyState").hidden = !empty;
    $("summaryItems").innerHTML = lines.map(({ quantity, product, variant }) => `
      <div class="sum-item" style="--accent:${product.accent}">
        <span class="ci-dot"></span>
        <span class="sum-name">${PP.esc(product.name)}<small>${PP.esc(variant.label)} × ${quantity}</small></span>
        <span>${PP.fmt(variant.price * quantity)}</span>
      </div>`).join("");
    const sub = PP.subtotal(cart);
    $("sumSubtotal").textContent = PP.fmt(sub);
    $("sumBac").textContent = PP.bacLabel(PP.count(cart));
    $("sumTotal").textContent = PP.fmt(sub);
  }

  // ---------- remember details (this browser only) ----------
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY)) || {};
    FIELDS.forEach((f) => { if (draft[f] && f !== "notes") form.elements[f].value = draft[f]; });
  } catch (e) {}
  form.addEventListener("input", () => {
    try {
      const d = {};
      FIELDS.forEach((f) => (d[f] = form.elements[f].value));
      localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch (e) {}
  });

  // ---------- validation ----------
  const helpDefaults = {};
  document.querySelectorAll(".help[data-for]").forEach((h) => (helpDefaults[h.dataset.for] = h.textContent));

  const rules = {
    name: (v) => (v.trim().length >= 2 ? "" : "Please enter your full name."),
    email: (v) => (PP.normalizeEmail(v) ? "" : "Please enter a valid email address."),
    phone: (v) => (PP.normalizePhone(v) ? "" : "Enter a Thai number (081 234 5678) or one with country code (+44 …)."),
    area: (v) => (v ? "" : "Please choose your delivery area."),
    address: (v) => (v.trim().length >= 5 ? "" : "Please enter your delivery address."),
    ruoConfirm: () => ($("ruoConfirm").checked ? "" : "Please confirm to continue.")
  };

  function check(field, show) {
    const el = $(field);
    const msg = rules[field](el.value);
    if (show) {
      const help = document.querySelector(`.help[data-for="${field}"]`);
      el.classList.toggle("invalid", !!msg);
      el.setAttribute("aria-invalid", msg ? "true" : "false");
      if (help) { help.textContent = msg || helpDefaults[field]; help.classList.toggle("error", !!msg); }
    }
    return !msg;
  }
  Object.keys(rules).forEach((f) => {
    $(f).addEventListener("blur", () => { if ($(f).value || f === "ruoConfirm") check(f, true); });
    $(f).addEventListener("input", () => { if ($(f).classList.contains("invalid")) check(f, true); });
    $(f).addEventListener("change", () => { if (f === "ruoConfirm" || f === "area") check(f, true); });
  });

  // ---------- submit ----------
  async function submitOrder(payload) {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const isJson = (res.headers.get("content-type") || "").includes("application/json");
    const data = isJson ? await res.json().catch(() => ({})) : {};
    if (res.ok && data.orderNo) return data;
    if (data.error) throw new Error(data.error);                       // validation message from the server
    if (!isJson) throw new Error("Ordering is temporarily unavailable. Please try again shortly, or use the contact form on our home page.");
    throw new Error(`Your order couldn't be placed (error ${res.status}). Please try again, or use the contact form on our home page.`);
  }

  // Preview mode only (see js/config.js): build the order in this browser, nothing is sent.
  function demoOrder(p) {
    const lines = PP.lines(cart);
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const rnd = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => alphabet[b % alphabet.length]).join("");
    const d = new Date();
    const orderNo = `PP-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${rnd(4)}`;
    const order = {
      orderNo, token: rnd(16), status: "pending", createdAt: d.toISOString(), reviewedAt: null, decisionNote: null, paymentLink: null,
      name: p.name.trim(), email: PP.normalizeEmail(p.email), phone: PP.normalizePhone(p.phone), area: p.area,
      address: p.address.trim(), notes: p.notes.trim(), emailEnabled: false, demo: true,
      items: lines.map((l) => ({ sku: l.sku, name: l.product.name, label: l.variant.label, price: l.variant.price, quantity: l.quantity })),
      subtotal: PP.subtotal(cart)
    };
    try { sessionStorage.setItem("pp_demo_order", JSON.stringify(order)); } catch (e) {}
    if (window.PPDemo) window.PPDemo.addOrder(order);
    return order;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("formError").hidden = true;
    const bad = Object.keys(rules).filter((f) => !check(f, true));
    if (bad.length) { $(bad[0]).focus(); return; }

    cart = PP.read();
    if (!Object.keys(cart).length) { renderSummary(); return; }

    const btn = $("submitBtn");
    btn.disabled = true;
    btn.textContent = "Placing order…";
    try {
      const payload = {
          name: form.elements.name.value,
          email: form.elements.email.value,
          phone: form.elements.phone.value,
          area: form.elements.area.value,
          address: form.elements.address.value,
          notes: form.elements.notes.value,
          website: form.elements.website.value,
          researchConfirmed: $("ruoConfirm").checked,
          items: Object.entries(cart).map(([sku, quantity]) => ({ sku, quantity }))
      };
      const data = window.PP_CONFIG && window.PP_CONFIG.demo ? demoOrder(payload) : await submitOrder(payload);
      PP.clear();
      try {
        const d = JSON.parse(localStorage.getItem(DRAFT_KEY)) || {};
        delete d.notes;
        localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
        // Remember recent orders so the customer can find their status page again
        const recent = JSON.parse(localStorage.getItem("pp_recent_orders")) || [];
        recent.unshift({ no: data.orderNo, t: data.token });
        localStorage.setItem("pp_recent_orders", JSON.stringify(recent.slice(0, 10)));
      } catch (e2) {}
      location.href = `order.html?no=${encodeURIComponent(data.orderNo)}&t=${encodeURIComponent(data.token)}&new=1`;
    } catch (err) {
      $("formError").textContent = err.message === "Failed to fetch"
        ? "We couldn't reach our server. Check your internet connection and try again."
        : err.message;
      $("formError").hidden = false;
      btn.disabled = false;
      btn.textContent = "Place Order";
    }
  });

  renderSummary();
})();
