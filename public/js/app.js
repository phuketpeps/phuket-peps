(function () {
  const { CATALOG, PP } = window;
  const $ = (id) => document.getElementById(id);
  let cart = PP.read();
  let lastAdded = null; // sku to highlight in the drawer

  // ---------- products ----------
  function renderProducts() {
    $("productGrid").innerHTML = CATALOG.map((p) => `
      <article class="product" style="--accent:${p.accent}">
        <div class="product-top">
          <div class="vial mini"><span class="cap"></span><span class="label">${p.short}</span></div>
          <span class="purity-pill">${p.purity}</span>
        </div>
        <h3>${p.name}</h3>
        <p class="tagline">${p.tagline}</p>
        <p class="desc">${p.description}</p>
        <div class="variant-row${p.variants.length === 1 ? " single" : ""}" role="radiogroup" aria-label="${p.name} size">
          ${p.variants.map((v, i) => `
            <label class="variant">
              <input type="radio" name="v-${p.id}" value="${v.sku}" ${i === 0 ? "checked" : ""} />
              <span>${v.label}<em>${PP.fmt(v.price)}</em></span>
            </label>`).join("")}
        </div>
        <p class="included"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9M12 8S10.5 3 8 3.5 7 8 12 8Zm0 0s1.5-5 4-4.5S17 8 12 8Z"/></svg><span><strong>Free with every vial:</strong> individually packaged sterile needles and alcohol swabs</span></p>
        <div class="product-foot">
          <span class="price" data-price-for="${p.id}">${PP.fmt(p.variants[0].price)}</span>
          <button class="btn btn-primary" data-add="${p.id}">Add to cart</button>
        </div>
        <p class="ruo-small">Research use only</p>
      </article>`).join("");

    $("productGrid").addEventListener("change", (e) => {
      if (e.target.type !== "radio") return;
      const { product, variant } = PP.index[e.target.value];
      document.querySelector(`[data-price-for="${product.id}"]`).textContent = PP.fmt(variant.price);
    });
    $("productGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-add]");
      if (!btn || btn.classList.contains("is-loading")) return;
      const sku = document.querySelector(`input[name="v-${btn.dataset.add}"]:checked`).value;
      // Shopify-style: brief loading state on the button, then the cart drawer slides open
      btn.classList.add("is-loading");
      btn.setAttribute("aria-busy", "true");
      setTimeout(() => {
        cart[sku] = Math.min((cart[sku] || 0) + 1, 20);
        PP.write(cart);
        lastAdded = sku;
        renderCart();
        btn.classList.remove("is-loading");
        btn.removeAttribute("aria-busy");
        openCart(true);
      }, 350);
    });
  }

  // ---------- cart drawer ----------
  function renderCart() {
    const lines = PP.lines(cart);
    $("cartCount").textContent = PP.count(cart);
    $("cartItems").innerHTML = lines.length
      ? lines.map(({ sku, quantity, product, variant }) => `
          <div class="cart-item${sku === lastAdded ? " just-added" : ""}" style="--accent:${product.accent}">
            <div class="ci-dot"></div>
            <div class="ci-info">
              <strong>${product.name}</strong>
              <span>${variant.label} · ${PP.fmt(variant.price)}</span>
              <span class="ci-free">+ free sterile needles &amp; alcohol swabs</span>
            </div>
            <div class="qty">
              <button data-dec="${sku}" aria-label="Decrease">−</button>
              <span>${quantity}</span>
              <button data-inc="${sku}" aria-label="Increase">+</button>
            </div>
          </div>`).join("")
      : `<p class="empty">Your cart is empty.</p>`;

    const subtotal = PP.subtotal(cart);
    $("cartSubtotal").textContent = PP.fmt(subtotal);
    $("cartTotal").textContent = PP.fmt(subtotal);
    const empty = lines.length === 0;
    $("checkoutBtn").classList.toggle("is-disabled", empty);
    $("checkoutBtn").setAttribute("aria-disabled", String(empty));
  }

  $("continueShopping").addEventListener("click", closeCart);
  $("cartItems").addEventListener("click", (e) => {
    $("addedBanner").hidden = true;
    const inc = e.target.dataset.inc, dec = e.target.dataset.dec;
    if (inc && cart[inc] < 20) cart[inc]++;
    if (dec && --cart[dec] <= 0) delete cart[dec];
    if (inc || dec) { PP.write(cart); renderCart(); }
  });
  $("checkoutBtn").addEventListener("click", (e) => {
    if (!Object.keys(cart).length) e.preventDefault();
  });

  let lastFocus = null;
  function openCart(added) {
    $("addedBanner").hidden = !added;
    if (!added) lastAdded = null;
    lastFocus = document.activeElement;
    $("cart").classList.add("open");
    $("cart").setAttribute("aria-hidden", "false");
    $("overlay").hidden = false;
    document.body.classList.add("no-scroll");
    $("cartClose").focus({ preventScroll: true });
  }
  function closeCart() {
    if (!$("cart").classList.contains("open")) return;
    $("cart").classList.remove("open");
    $("cart").setAttribute("aria-hidden", "true");
    $("overlay").hidden = true;
    document.body.classList.remove("no-scroll");
    lastAdded = null;
    if (lastFocus) lastFocus.focus({ preventScroll: true });
  }
  $("cartOpen").addEventListener("click", () => openCart(false));
  $("cartClose").addEventListener("click", closeCart);
  $("overlay").addEventListener("click", closeCart);
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeCart());
  // Keep cart in sync if it changes in another tab (e.g. after placing an order)
  window.addEventListener("storage", () => { cart = PP.read(); renderCart(); });

  // ---------- misc ----------
  $("year").textContent = new Date().getFullYear();
  renderProducts();
  renderCart();
  if (location.hash === "#cart") openCart(false);
})();
