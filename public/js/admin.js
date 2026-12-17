(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const thb = (n) => "฿" + Number(n).toLocaleString("en-US");
  const when = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
  const LABEL = { pending: "Pending", approved: "Approved", rejected: "Rejected", payment_sent: "Link sent", paid: "Paid", delivered: "Delivered" };
  const FULFILL = { to_be_shipped: "To be shipped", shipped: "Shipped", delivered: "Delivered" };
  const fmtDate = (iso) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  // Approved orders show their delivery status instead of just "Approved"
  const badge = (o) => (o.status === "approved"
    ? `<span class="badge f-${esc(o.fulfillment || "to_be_shipped")}">${esc(FULFILL[o.fulfillment] || FULFILL.to_be_shipped)}</span>`
    : `<span class="badge ${esc(o.status)}">${esc(LABEL[o.status] || o.status)}</span>`);

  let status = "pending";
  let q = "";
  let orders = [];
  let selected = null; // order_no
  let pollTimer;

  const DEMO = !!(window.PP_CONFIG && window.PP_CONFIG.demo && window.PPDemo);
  async function api(url, opts = {}) {
    if (DEMO) {
      const r = window.PPDemo.api(url, opts);
      if (r.status === 401 && !url.endsWith("/login")) { showLogin(); throw new Error("Signed out"); }
      if (!r.ok) throw new Error(r.data.error);
      return r.data;
    }
    const res = await fetch(url, {
      ...opts,
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      credentials: "same-origin",
      cache: "no-store"
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !url.endsWith("/login")) { showLogin(); throw new Error("Signed out"); }
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  }

  // ---------- auth ----------
  function showLogin(msg) {
    clearInterval(pollTimer);
    $("appView").hidden = true;
    $("loginView").hidden = false;
    if (msg) { $("loginError").textContent = msg; $("loginError").hidden = false; }
    $("password").focus();
  }
  function showApp() {
    $("loginView").hidden = true;
    $("appView").hidden = false;
    load();
    clearInterval(pollTimer);
    pollTimer = setInterval(() => { if (!document.hidden) load(true); }, 30000);
  }
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("loginError").hidden = true;
    try {
      await api("/api/admin/login", { method: "POST", body: JSON.stringify({ password: $("password").value }) });
      $("password").value = "";
      showApp();
    } catch (err) {
      $("loginError").textContent = err.message;
      $("loginError").hidden = false;
    }
  });
  $("logoutBtn").addEventListener("click", async () => {
    if (DEMO) window.PPDemo.api("/api/admin/logout", { method: "POST" });
    else await fetch("/api/admin/logout", { method: "POST" });
    showLogin();
  });

  // ---------- list ----------
  async function load(silent) {
    try {
      const data = await api(`/api/admin/orders?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);
      const prevAll = Number($("c-all").textContent);
      orders = data.orders;
      Object.entries(data.counts).forEach(([k, v]) => { const el = $("c-" + k); if (el) el.textContent = v; });
      document.title = `${data.counts.pending ? `(${data.counts.pending}) ` : ""}Orders — Phuket Peptides Admin`;
      if (silent && prevAll && data.counts.all > prevAll) toast("New order received");
      renderList();
      if (selected) {
        const o = orders.find((x) => x.order_no === selected);
        if (o) renderDetail(o); // keep panel fresh; if it left the current filter, keep showing last state
      }
      $("updated").textContent = "Updated " + new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    } catch (err) {
      if (err.message !== "Signed out") toast(err.message, true);
    }
  }

  function renderList() {
    $("emptyList").hidden = orders.length > 0;
    $("rows").innerHTML = orders.map((o) => `
      <tr data-no="${esc(o.order_no)}" class="${o.order_no === selected ? "sel" : ""}" tabindex="0">
        <td class="mono">${esc(o.order_no)}</td>
        <td class="nowrap">${esc(when(o.created_at))}</td>
        <td><strong>${esc(o.name)}</strong><br><span class="muted">${esc(o.phone)}</span></td>
        <td>${esc(o.area)}</td>
        <td>${o.items.map((i) => `${i.quantity}× ${esc(i.name)}`).join("<br>")}</td>
        <td class="num">${thb(o.subtotal)}</td>
        <td>${badge(o)}</td>
      </tr>`).join("");
  }

  $("rows").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-no]");
    if (tr) select(tr.dataset.no);
  });
  $("rows").addEventListener("keydown", (e) => {
    const tr = e.target.closest("tr[data-no]");
    if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(tr.dataset.no); }
  });

  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
    status = t.dataset.status;
    document.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-selected", String(x === t)));
    $("csvBtn").href = `/api/admin/orders.csv?status=${encodeURIComponent(status)}`;
    load();
  }));
  let searchTimer;
  $("search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { q = $("search").value.trim(); load(); }, 250);
  });
  $("refreshBtn").addEventListener("click", () => load());

  // ---------- detail ----------
  function select(no) {
    selected = no;
    const o = orders.find((x) => x.order_no === no);
    if (!o) return;
    history.replaceState(null, "", "#" + no);
    renderList();
    renderDetail(o);
    $("detail").hidden = false;
    document.body.classList.add("detail-open");
    $("rejectForm").hidden = true;
  }
  function closeDetail() {
    selected = null;
    $("detail").hidden = true;
    document.body.classList.remove("detail-open");
    history.replaceState(null, "", location.pathname);
    renderList();
  }
  $("closeDetail").addEventListener("click", closeDetail);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && selected) closeDetail(); });

  let shown = null; // the order currently in the detail panel (it may have left the filtered list)
  function renderDetail(o) {
    shown = o;
    $("dNo").textContent = o.order_no;
    $("dPlaced").textContent = "Placed " + new Date(o.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
    $("dStatus").outerHTML = badge(o).replace("<span ", '<span id="dStatus" ');

    $("dCustomer").innerHTML = [
      ["Name", o.name], ["Phone", o.phone], ["Email", o.email], ["Area", o.area], ["Address", o.address]
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("");

    const digits = o.phone.replace(/\D/g, "");
    $("dContact").innerHTML = `
      <a class="btn ghost" href="tel:${esc(o.phone)}">Call</a>
      <a class="btn ghost" href="https://wa.me/${esc(digits)}" target="_blank" rel="noopener">WhatsApp</a>
      <a class="btn ghost" href="mailto:${esc(o.email)}?subject=${encodeURIComponent("Your order " + o.order_no)}">Email</a>
      <button class="btn ghost" type="button" data-copy="${esc(`${o.name}\n${o.phone}\n${o.area}\n${o.address}`)}">Copy for rider</button>`;

    $("dItems").innerHTML = o.items.map((i) => `
      <div class="line"><span>${i.quantity}× ${esc(i.name)} <span class="muted">${esc(i.label)} @ ${thb(i.price)}</span></span><span>${thb(i.price * i.quantity)}</span></div>`).join("")
      + `<div class="line pack"><span>Pack: free sterile needles &amp; alcohol swabs × ${o.items.reduce((n, i) => n + i.quantity, 0)} vial${o.items.reduce((n, i) => n + i.quantity, 0) === 1 ? "" : "s"}</span><span>฿0</span></div>`
      + `<div class="line pack"><span>Pack: bacteriostatic water × ${o.items.reduce((n, i) => n + i.quantity, 0)} (free, one per vial)</span><span>฿0</span></div>`
      + `<div class="line total"><span>Total (excl. delivery)</span><span>${thb(o.subtotal)}</span></div>`;

    $("dNotesWrap").hidden = !o.notes;
    $("dNotes").textContent = o.notes || "";

    const pending = o.status === "pending";
    $("pendingActions").hidden = !pending;
    $("decidedInfo").hidden = pending || !["approved", "rejected"].includes(o.status);
    $("approveHint").hidden = !pending;
    if (!pending) {
      $("decidedText").textContent = `${LABEL[o.status] || o.status} ${o.reviewed_at ? "on " + new Date(o.reviewed_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : ""}` +
        (o.status === "rejected" && o.decision_note ? ` — Reason: ${o.decision_note}` : "");
    }

    const approved = o.status === "approved";
    $("fulfillBox").hidden = !approved;
    if (approved) {
      $("fulfillSelect").value = o.fulfillment || "to_be_shipped";
      $("fulfillTimes").textContent = [
        o.shipped_at && "Shipped " + fmtDate(o.shipped_at),
        o.delivered_at && "Delivered " + fmtDate(o.delivered_at)
      ].filter(Boolean).join(" · ");
    }

    if (document.activeElement !== $("internalNote")) $("internalNote").value = o.internal_note || "";

    $("dMeta").innerHTML = [["IP", o.ip], ["Browser", o.user_agent]]
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v || "—")}</dd></div>`).join("");
  }

  $("dContact").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copied delivery details"); } catch (err) { toast("Copy failed", true); }
  });

  async function decide(decision, extra = {}) {
    if (!selected) return;
    try {
      const { order, emailed } = await api(`/api/admin/orders/${encodeURIComponent(selected)}/decision`, {
        method: "POST", body: JSON.stringify({ decision, ...extra })
      });
      toast(`${order.order_no}: ${LABEL[decision]}${emailed ? " (customer emailed)" : ""}`);
      const i = orders.findIndex((x) => x.order_no === order.order_no);
      if (i >= 0) orders[i] = order;
      renderDetail(order);
      load(true);
    } catch (err) {
      if (err.message !== "Signed out") toast(err.message, true);
    }
  }
  $("approveBtn").addEventListener("click", () => decide("approved"));
  $("rejectToggle").addEventListener("click", () => { $("rejectForm").hidden = !$("rejectForm").hidden; if (!$("rejectForm").hidden) $("rejectReason").focus(); });
  $("rejectBtn").addEventListener("click", () => decide("rejected", { note: $("rejectReason").value, notify: $("notifyCustomer").checked }).then(() => { $("rejectReason").value = ""; }));
  $("reopenBtn").addEventListener("click", () => {
    const o = shown;
    if (o && o.status === "approved" && o.fulfillment && o.fulfillment !== "to_be_shipped" &&
        !confirm(`Move ${o.order_no} back to pending? This clears its delivery status (${o.fulfillment === "delivered" ? "Delivered" : "Shipped"}).`)) return;
    decide("pending");
  });

  $("fulfillSelect").addEventListener("change", async () => {
    if (!selected) return;
    const value = $("fulfillSelect").value;
    $("fulfillSelect").disabled = true;
    try {
      const { order } = await api(`/api/admin/orders/${encodeURIComponent(selected)}/fulfillment`, {
        method: "POST", body: JSON.stringify({ fulfillment: value })
      });
      toast(`${order.order_no}: ${FULFILL[value]}${value === "delivered" ? " (moved to Delivered)" : ""}`);
      const i = orders.findIndex((x) => x.order_no === order.order_no);
      if (i >= 0) orders[i] = order;
      renderDetail(order);
      load(true);
    } catch (err) {
      if (err.message !== "Signed out") toast(err.message, true);
      load(true);
    } finally {
      $("fulfillSelect").disabled = false;
    }
  });

  $("saveNote").addEventListener("click", async () => {
    if (!selected) return;
    try {
      const { order } = await api(`/api/admin/orders/${encodeURIComponent(selected)}/note`, {
        method: "POST", body: JSON.stringify({ note: $("internalNote").value })
      });
      const i = orders.findIndex((x) => x.order_no === order.order_no);
      if (i >= 0) orders[i] = order;
      $("noteSaved").hidden = false;
      setTimeout(() => ($("noteSaved").hidden = true), 1500);
    } catch (err) {
      if (err.message !== "Signed out") toast(err.message, true);
    }
  });

  // ---------- misc ----------
  let toastTimer;
  function toast(text, isError) {
    const el = $("toast");
    el.textContent = text;
    el.classList.toggle("error", !!isError);
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // ---------- start ----------
  document.querySelector('.tab[data-status="pending"]').setAttribute("aria-selected", "true");
  if (DEMO) {
    $("demoHint").hidden = false;
    $("demoBanner").hidden = false;
    $("csvBtn").hidden = true; // downloads need the real server
  }
  (DEMO ? Promise.resolve(window.PPDemo.api("/api/admin/session").data)
        : fetch("/api/admin/session", { cache: "no-store" }).then((r) => r.json())).then(async (s) => {
    if (!s.enabled) return showLogin("Admin is disabled: set ADMIN_PASSWORD (12+ characters) in the server's .env and restart.");
    if (!s.authed) return showLogin();
    showApp();
    // Deep link from the new-order email: /admin.html#PP-...
    const no = decodeURIComponent(location.hash.slice(1));
    if (no) {
      status = "all";
      document.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.status === "all")));
      await load();
      select(no);
    }
  }).catch(() => showLogin("Can't reach the server."));
})();
