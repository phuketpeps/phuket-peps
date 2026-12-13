/*
 * PREVIEW MODE ONLY (window.PP_CONFIG.demo === true, see js/config.js).
 * Stands in for the server in a static preview: orders live in this browser's localStorage,
 * and the admin gets a fake API with sample orders. Nothing is ever sent anywhere.
 * On the live site (demo: false) none of this is used.
 */
(function () {
  if (!(window.PP_CONFIG && window.PP_CONFIG.demo)) return;

  const KEY = "pp_demo_orders";
  const SEEDED = "pp_demo_seeded_v2";
  const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const rnd = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHA[b % ALPHA.length]).join("");
  const ymd = (d) => String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  const ago = (min) => new Date(Date.now() - min * 60000);

  function read() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function write(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {} }

  function item(sku, quantity) {
    const { product, variant } = window.PP.index[sku];
    return { sku, name: product.name, label: variant.label, price: variant.price, quantity };
  }
  function sample(minAgo, status, c, items, extra = {}) {
    const d = ago(minAgo);
    const its = items.map(([s, q]) => item(s, q));
    return {
      order_no: `PP-${ymd(d)}-${rnd(4)}`, token: rnd(16), status, created_at: d.toISOString(),
      name: c[0], email: c[1], phone: c[2], area: c[3], address: c[4], notes: c[5] || null,
      items: its, subtotal: its.reduce((s, i) => s + i.price * i.quantity, 0),
      ip: "sample", user_agent: "Sample order (preview)", reviewed_at: status === "pending" ? null : ago(minAgo - 20).toISOString(),
      decision_note: null, internal_note: null, payment_link: null, ...extra
    };
  }
  function seed() {
    if (localStorage.getItem(SEEDED)) return;
    const s = [
      sample(12, "pending", ["Sample: Mark Thompson", "mark.sample@example.com", "+66812345678", "Patong", "Sample Hotel Patong, room 512", "Please call on arrival"], [["reta-20", 1]]),
      sample(48, "pending", ["Sample: Lena Fischer", "lena.sample@example.com", "+491512345678", "Rawai", "Villa 7, Sample Road, Rawai\nhttps://maps.google.com/?q=rawai"], [["tesa-20", 2], ["mots-40", 1]]),
      sample(130, "pending", ["Sample: Somchai P.", "somchai.sample@example.com", "+66898765432", "Phuket Town", "45/12 Sample Rd, Talad Yai", "LINE: somchai_sample"], [["mots-40", 1]]),
      sample(200, "approved", ["Sample: Nina Rossi", "nina.sample@example.com", "+393331234567", "Karon", "Sample Beach Hotel Karon, room 14"], [["mots-40", 1]], { fulfillment: "shipped", shipped_at: ago(30).toISOString() }),
      sample(2900, "approved", ["Sample: Tom Becker", "tom.sample@example.com", "+66851112233", "Chalong", "12/3 Sample Soi, Chalong"], [["tesa-20", 1]], { fulfillment: "delivered", shipped_at: ago(2700).toISOString(), delivered_at: ago(2650).toISOString() }),
      sample(300, "approved", ["Sample: James Carter", "james.sample@example.com", "+447700900123", "Kata", "Sample Resort Kata, room 208"], [["reta-20", 2]], { internal_note: "Called, confirmed address." }),
      sample(1500, "rejected", ["Sample: Alex Kim", "alex.sample@example.com", "+821012345678", "Other (Phuket)", "Koh Yao Noi pier"], [["tesa-20", 1]], { decision_note: "Outside our delivery area." })
    ];
    // Browsers seeded by an older preview already have the first samples: add only the new ones.
    const hadV1 = localStorage.getItem("pp_demo_seeded_v1");
    write([...read(), ...(hadV1 ? s.filter((o) => o.fulfillment) : s)]);
    localStorage.setItem(SEEDED, "1");
  }

  const ok = (data) => ({ ok: true, status: 200, data });
  const fail = (status, error) => ({ ok: false, status, data: { error } });

  // Mimics the server's /api/admin/* responses
  function api(url, opts = {}) {
    seed();
    const u = new URL(url, location.href);
    const method = (opts.method || "GET").toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : {};
    let list = read();

    if (u.pathname.endsWith("/api/admin/session")) return ok({ authed: sessionStorage.getItem("pp_demo_admin") === "1", enabled: true });
    if (u.pathname.endsWith("/api/admin/login")) {
      if (!body.password) return fail(401, "Wrong password.");
      sessionStorage.setItem("pp_demo_admin", "1");
      return ok({ ok: true });
    }
    if (u.pathname.endsWith("/api/admin/logout")) { sessionStorage.removeItem("pp_demo_admin"); return ok({ ok: true }); }
    if (sessionStorage.getItem("pp_demo_admin") !== "1") return fail(401, "Not signed in.");

    if (u.pathname.endsWith("/api/admin/orders") && method === "GET") {
      const status = u.searchParams.get("status") || "pending";
      const q = (u.searchParams.get("q") || "").toLowerCase();
      const cat = (o) => (o.status === "approved" && o.fulfillment === "delivered" ? "delivered" : o.status);
      const counts = { pending: 0, approved: 0, delivered: 0, rejected: 0, all: list.length };
      list.forEach((o) => (counts[cat(o)] = (counts[cat(o)] || 0) + 1));
      const orders = list
        .filter((o) => status === "all" || cat(o) === status)
        .filter((o) => !q || [o.order_no, o.name, o.email, o.phone, o.area].some((v) => String(v).toLowerCase().includes(q)))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return ok({ counts, orders });
    }
    const m = u.pathname.match(/\/api\/admin\/orders\/([^/]+)\/(decision|note|fulfillment)$/);
    if (m && method === "POST") {
      const i = list.findIndex((o) => o.order_no === decodeURIComponent(m[1]));
      if (i < 0) return fail(404, "Order not found.");
      if (m[2] === "decision") {
        if (!["approved", "rejected", "pending"].includes(body.decision)) return fail(400, "Invalid decision.");
        list[i].status = body.decision;
        list[i].reviewed_at = body.decision === "pending" ? null : new Date().toISOString();
        list[i].decision_note = body.decision === "rejected" ? String(body.note || "").slice(0, 500) || null : null;
        if (body.decision === "approved") list[i].fulfillment = list[i].fulfillment || "to_be_shipped";
        else Object.assign(list[i], { fulfillment: null, shipped_at: null, delivered_at: null });
      } else if (m[2] === "fulfillment") {
        const f = body.fulfillment;
        if (!["to_be_shipped", "shipped", "delivered"].includes(f)) return fail(400, "Invalid delivery status.");
        if (list[i].status !== "approved") return fail(409, "Only approved orders have a delivery status.");
        const t = new Date().toISOString();
        list[i].fulfillment = f;
        list[i].shipped_at = f === "to_be_shipped" ? null : list[i].shipped_at || t;
        list[i].delivered_at = f === "delivered" ? list[i].delivered_at || t : null;
      } else {
        list[i].internal_note = String(body.note || "").slice(0, 2000) || null;
      }
      write(list);
      return ok({ order: list[i], emailed: false });
    }
    return fail(404, "Not available in preview mode.");
  }

  window.PPDemo = {
    api,
    // Called by checkout.js in preview mode
    addOrder(o) {
      const list = read();
      list.push({
        order_no: o.orderNo, token: o.token, status: "pending", created_at: o.createdAt, name: o.name, email: o.email,
        phone: o.phone, area: o.area, address: o.address, notes: o.notes || null, items: o.items, subtotal: o.subtotal,
        ip: "preview", user_agent: navigator.userAgent.slice(0, 300), reviewed_at: null, decision_note: null, internal_note: null, payment_link: null
      });
      write(list);
    },
    // Called by order.js in preview mode: returns the customer view, reflecting admin decisions
    getOrder(no) {
      const o = read().find((x) => x.order_no === no);
      if (!o) return null;
      return {
        orderNo: o.order_no, status: o.status, createdAt: o.created_at, reviewedAt: o.reviewed_at,
        decisionNote: o.status === "rejected" ? o.decision_note : null, paymentLink: null,
        fulfillment: o.status === "approved" ? o.fulfillment || "to_be_shipped" : null,
        shippedAt: o.status === "approved" ? o.shipped_at || null : null, deliveredAt: o.status === "approved" ? o.delivered_at || null : null,
        name: o.name, email: o.email, phone: o.phone, area: o.area, address: o.address, notes: o.notes,
        items: o.items, subtotal: o.subtotal, emailEnabled: false, demo: true
      };
    }
  };
})();
