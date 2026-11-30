# Edge Boutique Commerce — Full-Stack Cloudflare E-Commerce & Razorpay Engine

> *Sanitized public showcase of a live production client storefront deployed at https://packingtoprofit.xyz (client PII and production infrastructure IDs replaced with demo placeholders).*

A full-stack serverless e-commerce storefront, customer portal, and owner operations dashboard running entirely at the edge on **Cloudflare Workers**, **Hono**, **Cloudflare D1** (SQLite), **Cloudflare R2** object storage, and **Razorpay** payments.

---

## Key Backend Engineering Highlights

- **Server-Side Razorpay Integration:** Server-verified order creation (`createRazorpayOrder`) paired with constant-time Web Crypto **HMAC-SHA256 webhook signature verification** (`verifyRazorpayWebhookSignature` on `POST /api/webhooks/razorpay`) and idempotent payment state transitions (`WHERE status = 'awaiting_payment'` for COD advance and `WHERE status IN ('awaiting_payment', 'pending')` for full online payments) supporting both **Full Online Pay** and **₹200 COD Advance prepayment** (configured server-side via `cod_advance_paise`).
- **Concurrency-Safe Atomic Inventory:** Enforced at the storage layer via SQLite `CHECK (stock >= 0)` on `product_sizes` combined with `DB.batch()` transactional stock deduction + rollback (both when a concurrent batch hits a constraint conflict and if Razorpay order initialization fails), plus a scheduled Cloudflare Cron (`*/10 * * * *` -> `releaseExpiredOrders`) that atomically cancels expired `awaiting_payment` orders after 15 minutes and restores reserved stock without double-restoration (`stock_released = 0`).
- **Secure Single-Owner Admin & Customer Portal:** Web Crypto **PBKDF2-SHA256** (100,000 iterations, 16-byte random salt, constant-time byte comparison) authentication (`src/lib/auth.ts`), D1-backed IP rate limiting (`login_attempts`: 5 failed attempts per 15-minute window), SHA-256 hashed **HttpOnly; SameSite=Lax** session tokens (`admin_sessions` / `customer_sessions`), and authenticated **Cloudflare R2** media uploads (`handleUploadImage` for product images/videos and `handleUploadReviewMedia` for customer review attachments).

---

## Architecture & Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Edge Compute & Routing** | Cloudflare Workers + Hono v4 | REST API, webhook receiver, `/images/*` R2 proxy, Cron trigger |
| **Database** | Cloudflare D1 (SQLite) | Relational schema, atomic inventory batches, sessions, rate-limiting |
| **Object Storage** | Cloudflare R2 | Product photography, category covers, size chart, customer review media |
| **Payments** | Razorpay REST API + Webhooks | Server-side INR order creation, UPI/Cards/Netbanking, ₹200 COD advance |
| **Frontend** | Cloudflare Static Assets + Vanilla JS + Tailwind CDN | Storefront, global SKU/keyword search, cart drawer, checkout, customer & admin portals |
| **Notifications** | Server-side WhatsApp order alerts | Automated post-payment / COD order dispatch summaries (`src/lib/whatsapp.ts`) |

---

## Project Structure

```text
├── migrations/                  # D1 SQL schema migrations (0001 through 0008)
├── public/                      # Static storefront & admin UI served by Cloudflare Assets
│   ├── index.html               # Homepage, category showcase, search, customer reviews
│   ├── category.html            # Category catalog & filtering
│   ├── product.html             # Product gallery, live per-size inventory & size chart
│   ├── checkout.html            # Authenticated checkout with shipping & COD advance / online pay
│   ├── order-confirmation.html  # Order status tracker & post-checkout review modal
│   ├── account.html             # Customer login, signup & order history portal
│   ├── policies.html            # Shipping, exchange, privacy & terms pages
│   ├── admin/index.html         # Store owner dashboard (inventory, orders, media, settings)
│   └── js/                      # Modular client-side API, cart, checkout & admin controllers
├── scripts/
│   └── hash-password.mjs        # CLI helper to generate PBKDF2-SHA256 admin password hashes
├── src/
│   ├── index.ts                 # Hono app root, API routes, R2 image streaming & Cron handler
│   ├── handlers/                # Route handlers (checkout, admin, customer, reviews)
│   ├── lib/                     # Auth, Razorpay REST/HMAC, WhatsApp alerts, validation
│   ├── middleware/              # Error handling middleware
│   └── routes/                  # Modular route helpers
├── seed.sql                     # Demo categories, products, S/M/L/XL inventory & settings
├── wrangler.toml                # Sanitized Worker, D1, R2 & Cron configuration template
└── .dev.vars.example            # Template for local development secrets
```

---

## Local Development Setup

### 1. Install Dependencies & Typecheck
```bash
npm ci
npx tsc --noEmit
```

### 2. Configure Wrangler & Environment Secrets
Update `wrangler.toml` with your own Cloudflare D1 `database_id` (replacing `YOUR_CLOUDFLARE_D1_DATABASE_ID`) and R2 bucket, then copy `.dev.vars.example` to `.dev.vars` and fill in your credentials:
```bash
cp .dev.vars.example .dev.vars
```
Generate an admin password hash with:
```bash
node scripts/hash-password.mjs "<your-admin-password>"
```

### 3. Apply D1 Migrations & Seed Demo Data
```bash
npx wrangler d1 migrations apply boutique-db --local
npx wrangler d1 execute boutique-db --local --file=./seed.sql
```

### 4. Run Locally
```bash
npx wrangler dev
```
Open `http://127.0.0.1:8787` to browse the storefront or `http://127.0.0.1:8787/admin` for the admin portal.

### 5. Production Secrets (Cloudflare Workers)
Configure runtime secrets in your own Cloudflare account before deploying:
```bash
npx wrangler secret put ADMIN_PASSWORD_HASH
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET
npx wrangler secret put WHATSAPP_CLOUD_TOKEN
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
```

---

© 2026 Manan Bidawatka — All Rights Reserved (Public portfolio showcase for technical evaluation).
