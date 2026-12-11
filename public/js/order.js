(function () {
  const { PP } = window;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const no = params.get("no");
  const token = params.get("t");
  const isNew = params.get("new") === "1";

  const STATUS = {
    pending: {
      icon: "⏳", cls: "pending",
      title: (o) => (isNew ? `Thank you, ${o.name.split(" ")[0]}. Your order is placed.` : "Your order is under review"),
      text: "No payment has been taken. We're reviewing your order and will email you a secure payment link once it's approved."
    },
    approved: {
      icon: "✓", cls: "approved",
      title: () => "Your order is approved",
      text: "Your secure payment link is on its way to your email. Once payment is received, a rider delivers your order."
    },
    rejected: {
      icon: "✕", cls: "rejected",
      title: () => "We can't fulfil this order",
      text: "No payment was taken. Message us on LINE if you have questions."
    }
  };
  const STEPS = ["Order placed", "Review", "Payment link sent", "Paid", "Delivered"];
  const stepIndex = { pending: 1, approved: 2, payment_sent: 3, paid: 4, delivered: 5, rejected: 1 };

  function render(o) {
    const s = STATUS[o.status] || STATUS.pending;
    $("orderHero").className = `order-hero ${s.cls}`;
    $("statusIcon").textContent = s.icon;
    $("statusTitle").textContent = s.title(o);
    $("statusText").textContent = s.text;
    if (o.status === "rejected" && o.decisionNote) $("statusText").textContent += ` Reason: ${o.decisionNote}`;
    if (o.paymentLink && /^https:\/\//.test(o.paymentLink)) {
      const a = document.createElement("a");
      a.href = o.paymentLink; a.className = "btn btn-primary"; a.rel = "noopener"; a.textContent = "Pay now";
      $("statusText").after(a);
    }
    $("orderNo").textContent = o.orderNo;

    const current = stepIndex[o.status] ?? 1;
    $("progress").innerHTML = STEPS.map((label, i) => {
      let cls = i < current ? "done" : i === current ? "current" : "";
      if (o.status === "rejected" && i === 1) { cls = "failed"; label = "Not approved"; }
      if (o.status === "rejected" && i > 1) cls = "muted-step";
      return `<li class="${cls}">${PP.esc(label)}</li>`;
    }).join("");

    $("items").innerHTML = o.items.map((i) => `
      <div class="sum-item">
        <span class="sum-name">${PP.esc(i.name)}<small>${PP.esc(i.label)} × ${i.quantity}</small></span>
        <span>${PP.fmt(i.price * i.quantity)}</span>
      </div>`).join("");
    $("subtotal").textContent = PP.fmt(o.subtotal);
    $("total").textContent = PP.fmt(o.subtotal);

    const rows = [
      ["Name", o.name], ["Email", o.email], ["Phone", o.phone], ["Area", o.area], ["Address", o.address],
      ...(o.notes ? [["Notes", o.notes]] : []),
      ["Placed", new Date(o.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })]
    ];
    $("details").innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${PP.esc(v)}</dd></div>`).join("");
    $("emailEcho").textContent = o.email;
    if (o.emailEnabled) $("bookmarkNote").textContent = "Bookmark this page to check your status. We've also emailed you this link.";
    document.querySelector(".next-steps").hidden = o.status === "rejected";

    $("demoNote").hidden = !o.demo;
    $("loading").hidden = true;
    $("order").hidden = false;
  }

  $("copyBtn").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("orderNo").textContent); $("copyBtn").textContent = "Copied"; }
    catch (e) { $("copyBtn").textContent = "Select & copy"; }
    setTimeout(() => ($("copyBtn").textContent = "Copy"), 1800);
  });

  const DEMO = window.PP_CONFIG && window.PP_CONFIG.demo;
  async function load() {
    if (DEMO) {
      // Preview mode: the order only exists in this browser (see js/config.js)
      const last = JSON.parse(sessionStorage.getItem("pp_demo_order") || "null");
      const wanted = no || (last && last.orderNo);
      const o = (wanted && window.PPDemo && window.PPDemo.getOrder(wanted)) || (last && (!no || last.orderNo === no) ? last : null);
      if (!o) throw new Error("not found");
      return o;
    }
    if (!no || !token) throw new Error("missing");
    const res = await fetch(`/api/orders/${encodeURIComponent(no)}?t=${encodeURIComponent(token)}`, { cache: "no-store" });
    if (!res.ok) throw new Error("not found");
    return res.json();
  }

  load().then((o) => {
    render(o);
    if (isNew && !DEMO) history.replaceState(null, "", location.pathname + `?no=${encodeURIComponent(no)}&t=${encodeURIComponent(token)}`);
    // Refresh status while the page is open
    setInterval(() => load().then(render).catch(() => {}), 60000);
  }).catch(() => {
    $("loading").hidden = true;
    $("notFound").hidden = false;
  });
})();
