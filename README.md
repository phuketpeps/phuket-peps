# Phuket Peptides — website

Storefront + order-review system. **No payment is taken on the site.** Customers place an order, you review it in the admin, and approved orders get a payment link (pipeline to be built).

## Flow
1. Customer adds products to the cart and goes to **/checkout**. Name, email, phone, Phuket area and address are required, plus the research-use confirmation.
2. The order is saved as **pending** and the customer lands on **/order?no=…&t=…**, a private status page (the `t` token keeps other people out). With email set up they also get a confirmation email containing that link, and you get a new-order alert.
3. You open **/admin**, review the order, then **Approve** or **Reject** (with an optional reason emailed to the customer). Orders can be moved back to pending, and you can keep internal notes and export CSV.
4. *(Later)* Approved orders get a payment link. The hook is marked in `server.js` (`decision === "approved"`), and the database already has `payment_link`, `payment_sent_at` and `paid_at` columns. The status page shows a **Pay now** button as soon as `payment_link` is set.

## Run locally
Requires **Node.js 22.13+** (uses the built-in SQLite).
```
npm install
cp .env.example .env      # set ADMIN_PASSWORD at least
npm start                 # site: http://localhost:3000   admin: http://localhost:3000/admin
```

## Files
| Path | What |
|---|---|
| `public/js/catalog.js` | Products and prices (the server uses these prices, never the browser's) |
| `public/index.html` | Storefront |
| `public/checkout.html`, `js/checkout.js` | Customer details form |
| `public/order.html`, `js/order.js` | Customer order-status page |
| `public/admin.html`, `js/admin.js`, `css/admin.css` | Admin dashboard |
| `server.js` | API: orders, status, admin |
| `lib/db.js` | SQLite order storage (`data/orders.db`) |
| `lib/validate.js` | Input validation, delivery-area list |
| `lib/mail.js` | Optional SMTP emails |
| `lib/auth.js` | Admin password login + signed session cookie |

## Deploy
Any Node host works. **The database is a file, so it needs a persistent disk.** Many free tiers wipe the disk on every deploy, which would delete all orders.
- Render: add a Disk, set `DATA_DIR` to its mount path. Railway: add a Volume. A VPS works as-is.
- Set `PUBLIC_URL=https://your-domain`, `ADMIN_PASSWORD`, `SESSION_SECRET` and `TRUST_PROXY=1`.
- Back up `data/orders.db` regularly.

## Security notes
- Admin uses one shared password with login rate-limiting (8 attempts / 15 min per IP) and a 12-hour signed httpOnly cookie. Use a long random password and HTTPS.
- Order creation is rate-limited (10/hour per IP) and has a hidden honeypot field against bots.
- Customer data is personal data under Thailand's PDPA: keep the database private, don't share exports, and delete what you no longer need.

## Placeholders to replace before launch
- LINE / WhatsApp / email links (`index.html` contact section)
- Sample COA card (`index.html` purity section)
- Delivery areas (`lib/validate.js` **and** `checkout.html` dropdown), cut-off time (15:00), review time ("within an hour")
