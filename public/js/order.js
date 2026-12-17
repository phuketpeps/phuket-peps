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
    shipped: {
      icon: "🛵", cls: "approved",
      title: () => "Your order is on its way",
      text: "A rider is delivering your order. Please have cash ready for the delivery fee."
    },
    delivered: {
      icon: "✓", cls: "approved",
      title: () => "Your order was delivered",
      text: "Thank you for ordering from Phuket Peptides."
    },
    rejected: {
      icon: "✕", cls: "rejected",
      title: () => "We can't fulfil this order",
      text: "No payment was taken. Use the contact form on our home page if you have questions."
    }
  };
  const STEPS = ["Order placed", "Review", "Shipped", "Delivered"];
  // Index of the step in progress; everything before it is done.
  const stepIndex = { pending: 1, approved: 2, shipped: 3, delivered: 4, rejected: 1 };
  // Approved orders are shown by their delivery status
  const view = (o) => (o.status === "approved" && ["shipped", "delivered"].includes(o.fulfillment) ? o.fulfillment : o.status);

  function render(o) {
    const s = STATUS[view(o)] || STATUS.pending;
    $("orderHero").className = `order-hero ${s.cls}`;
    $("statusIcon").textContent = s.icon;
    $("statusTitle").textContent = s.title(o);
    $("statusText").textContent = s.text;
    if (o.status === "rejected" && o.decisionNote) $("statusText").textContent += ` Reason: ${o.decisionNote}`;
    if (view(o) === "delivered" && o.deliveredAt)
      $("statusText").textContent = `Delivered ${new Date(o.deliveredAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}. ` + s.text;
    if (o.paymentLink && /^https:\/\//.test(o.paymentLink) && view(o) === "approved" && !document.querySelector(".pay-now")) {
      const a = document.createElement("a");
      a.href = o.paymentLink; a.className = "btn btn-primary pay-now"; a.rel = "noopener"; a.textContent = "Pay now";
      $("statusText").after(a);
    }
    $("orderNo").textContent = o.orderNo;

    const current = stepIndex[view(o)] ?? 1;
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
    $("orderBac").textContent = PP.bacLabel(o.items.reduce((n, i) => n + i.quantity, 0));
    $("total").textContent = PP.fmt(o.subtotal);

    const rows = [
      ["Name", o.name], ["Email", o.email], ["Phone", o.phone], ["Area", o.area], ["Address", o.address],
      ...(o.notes ? [["Notes", o.notes]] : []),
      ["Placed", new Date(o.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })]
    ];
    $("details").innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${PP.esc(v)}</dd></div>`).join("");
    $("emailEcho").textContent = o.email;
    if (o.emailEnabled) $("bookmarkNote").textContent = "Bookmark this page to check your status. We've also emailed you this link.";
    document.querySelector(".next-steps").hidden = view(o) !== "pending" && view(o) !== "approved";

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
