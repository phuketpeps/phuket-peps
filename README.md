# Phuket Peptides — website

Storefront + order-review system on **Cloudflare Workers + D1**. **No payment is taken on the site.** Customers place an order, you review it in the admin, and approved orders get a payment step (to be built).

## Flow
1. Customer adds products to the cart and goes to **/checkout**. Name, email, phone, Phuket area and address are required, plus the research-use confirmation.
2. The order is saved as **pending** and the customer lands on **/order?no=…&t=…**, a private status page (the `t` token keeps other people out). With email set up they also get a confirmation email, and you get a new-order alert.
3. You open **/admin**, review the order, then **Approve** or **Reject** (with an optional reason emailed to the customer). Orders can be moved back to pending; internal notes; CSV export.
4. *(Later)* Payment step on approval. The hook is marked in `worker/index.js` (`decision === "approved"`); the database already has `payment_link`, `payment_sent_at` and `paid_at` columns, and the status page shows a **Pay now** button once `payment_link` is set.

## Project layout
| Path | What |
|---|---|
| `public/` | Static site served by Cloudflare (storefront, checkout, order page, admin) |
| `public/js/catalog.js` | Products and prices. The Worker uses these prices, never the browser's |
| `public/js/config.js` | `demo: false` on the real site. `true` only for static previews without a backend |
| `public/_headers` | Security headers for static pages |
| `worker/index.js` | API: orders, order status, admin |
| `worker/db.js` | D1 queries, rate limiting |
| `worker/validate.js` | Input validation, delivery-area list |
| `worker/auth.js` | Admin password login + signed session cookie |
| `worker/mail.js` | Optional email via Resend |
| `migrations/` | Database schema |
| `wrangler.jsonc` | Cloudflare configuration |

## First-time setup on Cloudflare
Requires Node.js 20+ and a Cloudflare account. Run in the project folder:
```
npm install
npx wrangler login                                   # opens the browser to authorise
npx wrangler d1 create phuketpeps            # prints a database_id
```
Paste the printed `database_id` into `wrangler.jsonc` (replace `REPLACE_WITH_YOUR_D1_DATABASE_ID`), then:
```
npm run db:migrate                                   # creates the tables in the live database
npx wrangler secret put ADMIN_PASSWORD               # 12+ characters
npx wrangler secret put SESSION_SECRET               # long random string, see below
npm run deploy
```
Generate a session secret with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

### Custom domain
Cloudflare dashboard → Workers & Pages → `phuket-peps` → Settings → Domains & Routes → Add → Custom domain → `phuketpeptides.fit` (and `www.phuketpeptides.fit`). The domain must be on Cloudflare DNS first. HTTPS is automatic.

### Email (optional)
Sign up at resend.com, verify your domain there (it gives you DNS records to add in Cloudflare), then:
```
npx wrangler secret put RESEND_API_KEY
```
and set `MAIL_FROM` (e.g. `Phuket Peptides <orders@phuketpeptides.fit>`) and `ADMIN_NOTIFY_EMAIL` in `wrangler.jsonc` → `vars`, then `npm run deploy`.

> **Live setup (done):** D1 database `phuketpeps` (id `79d98591-a2d0-4873-b95d-564964d50186`) with tables created from `migrations/0001_init.sql` in the dashboard console. Because they were created by hand, `npm run db:migrate` may re-run `0001_init.sql` once; it only uses `IF NOT EXISTS`, so that is harmless.

> **Schema upgrades:** columns added after launch (`fulfillment`, `shipped_at`, `delivered_at` for delivery tracking) are added automatically by the Worker on its first request (`ensureSchema` in `worker/db.js`). No console step needed.

## Local development
```
cp .dev.vars.example .dev.vars      # local admin password etc.
npm run db:migrate:local
npm run dev                         # http://localhost:8787  admin: /admin
```

## Backups
Export the live database regularly:
```
npx wrangler d1 export phuketpeps --remote --output=backup-$(date +%F).sql
```
D1 also keeps 30 days of point-in-time history ("Time Travel"), restorable with `npx wrangler d1 time-travel`.

## Security notes
- Admin: one shared password, login limited to 8 attempts / 15 min per IP, 12-hour signed httpOnly cookie (Secure on HTTPS).
- Orders limited to 10/hour per IP; hidden honeypot field against bots.
- Customer data is personal data under Thailand's PDPA: keep the admin password private, don't share exports, delete what you no longer need.

## Placeholders to replace before launch
- LINE / WhatsApp / email links (`public/index.html` contact section)
- Sample COA card (`public/index.html` purity section)
- Delivery areas (`worker/validate.js` **and** `public/checkout.html`), cut-off time (15:00), review time ("within an hour")
