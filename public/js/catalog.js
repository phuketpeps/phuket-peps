/*
 * Single source of truth for products and prices.
 * Loaded by the browser (window.CATALOG) AND by server.js (require),
 * so the server always charges the price defined here — never a price sent by the browser.
 * Prices are in Thai Baht (THB). PLACEHOLDER PRICES — set your own before launch.
 */
(function (root) {
  const CATALOG = [
    {
      id: "retatrutide",
      name: "Retatrutide",
      short: "RETA",
      tagline: "GIP / GLP-1 / Glucagon triple receptor agonist",
      description:
        "Lyophilised Retatrutide (LY3437943), a single peptide acting on the GIP, GLP-1 and glucagon receptors. Supplied as a sterile-filtered, freeze-dried powder in a sealed vial.",
      purity: "≥ 99% (HPLC)",
      accent: "#0e7c86",
      variants: [
        { sku: "reta-20", label: "20 mg vial", price: 4000 }
      ]
    },
    {
      id: "tesamorelin",
      name: "Tesamorelin",
      short: "TESA",
      tagline: "Synthetic GHRH analogue (44 amino acids)",
      description:
        "Lyophilised Tesamorelin, a stabilised analogue of growth-hormone-releasing hormone. Supplied as a sterile-filtered, freeze-dried powder in a sealed vial.",
      purity: "≥ 99% (HPLC)",
      accent: "#d9822b",
      variants: [
        { sku: "tesa-20", label: "20 mg vial", price: 3700 }
      ]
    },
    {
      id: "mots-c",
      name: "MOTS-c",
      short: "MOTS-c",
      tagline: "Mitochondrial-derived peptide (16 amino acids)",
      description:
        "Lyophilised MOTS-c, a peptide encoded in the mitochondrial 12S rRNA region and studied for its role in metabolic regulation. Supplied as a freeze-dried powder in a sealed vial.",
      purity: "≥ 99% (HPLC)",
      accent: "#5b6ee1",
      variants: [
        { sku: "mots-40", label: "40 mg vial", price: 5500 }
      ]
    }
  ];

  const api = { CATALOG };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== "undefined" ? window : this);
