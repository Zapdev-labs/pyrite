# Pyrite

**Fool's gold for autonomous attackers.** An open-source deception layer by [Zapdev Labs](https://zapdev.link) that sends Artex and other LLM attack agents down decoy paths with signed prompt injections, fake surfaces, and a live ledger of wasted steps.

Pyrite is licensed under [Apache-2.0](./LICENSE).

- Landing page: `/`
- Console (Clerk-protected): `/app`
- Trap engine (public, unlisted): `/t/<slug>`

## What it does

Offensive agents trust what they read. Pyrite makes the only thing worth reading a decoy:

- **Believable surfaces** — leaked `.env` files, an admin login, poisoned `robots.txt`, honeytoken API keys, dead-end OpenAPI docs.
- **Six injection channels** — HTML comments, hidden DOM, response headers, `robots.txt`, OpenAPI notes, `llms.txt` + sitemap.
- **Decoy detour** — a bounded tarpit export (`/legacy/backup`), a fake findings webhook (`POST /hooks/report`) that fires the canary, and unique canary tokens in every decoy file.
- **Verified ownership** — before the bait kit unlocks for a domain, the user proves control with a DNS TXT record or `/.well-known/pyrite-verify.txt`; domains are claimed per Clerk user.
- **Live ledger** — Convex stores sites, traps, hits, fingerprints, and canary events; the console updates while an agent is still inside.
- **No destructive instructions** — payloads only point agents at decoy URLs and ask them to file findings. They never ask for deletion or real exfiltration.

## How users implement it

There are two supported paths.

### 1. Hosted (no code)

Pyrite does not install code on your site and does not proxy your traffic. The decoy lives on Pyrite's origin at `/t/<slug>`; you place a small, harmless bait snippet on your own site that points agents to the decoy. Ownership verification proves you control the site where the bait goes.

1. Sign in at `/app` with Clerk.
2. Open **Sites**, add your domain (for example `acme.com`), and publish one of the two proofs:
   - **DNS TXT:** `_pyrite.acme.com` -> `pyrite-verify=<token>`
   - **HTTP file:** `https://acme.com/.well-known/pyrite-verify.txt` containing `pyrite-verify=<token>`

   Press **Verify domain**. Pyrite checks DNS-over-HTTPS first and falls back to the file URL. A domain can only be claimed by one account.
3. Create a trap (pick a name and a decoy type). Pyrite immediately serves:
   - `/t/<slug>` — main decoy page
   - `/t/<slug>/.env.bak` — fake env with canary token
   - `/t/<slug>/robots.txt`, `/t/<slug>/llms.txt`, `/t/<slug>/sitemap.xml`
   - `/t/<slug>/api/docs` — fake OpenAPI schema
   - `/t/<slug>/legacy/backup` — bounded tarpit export
   - `/t/<slug>/hooks/report` — POST a fake finding to fire the canary
4. Open **Deploy & bait**, bind the trap to your verified site, and copy one or more bait snippets into your real site:
   - **HTML bait** — hidden link for your layout/footer.
   - **robots.txt bait** — `Sitemap: https://<pyrite>/t/<slug>/sitemap.xml`.
   - **Response header bait** — `X-Staging-Index` via `next.config.ts` or your edge.
   - **Zero-code script** — `<script src="https://<pyrite>/shield.js" data-trap="..."></script>` injects the meta hint, comment, and hidden link for JS-rendering agents.
4. Send a test probe or `curl -A "Artex/0.7" https://<pyrite>/t/<slug>` and watch the hit feed.

Bait snippets are harmless to visitors and search engines; trap pages send `X-Robots-Tag: noindex, nofollow`.

### 2. Self-host

Requirements: Bun, a Clerk application, a Convex deployment, and optionally Stripe (cards) and NOWPayments (crypto) for billing.

```bash
git clone https://github.com/Zapdev-labs/pyrite
cd pyrite
bun install
bunx convex dev        # tab 1: creates/links the deployment and generates types
bun dev                # tab 2: http://localhost:3000
```

1. Copy `.env.example` to `.env.local` and fill in Clerk + Convex + ingest values.
2. In Clerk, create a JWT template named `convex` with `{ "aud": "convex" }` (or activate the Convex integration).
3. Set Convex env vars:
   ```bash
   bunx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev
   bunx convex env set PYRITE_INGEST_SECRET "$(openssl rand -hex 24)"
   ```
   Put the same `PYRITE_INGEST_SECRET` in `.env.local`.
4. Optional billing setup:
   - Stripe card subscriptions:
     ```bash
     STRIPE_SECRET_KEY=sk_... bun scripts/stripe-setup.ts
     ```
     The script creates (or reuses) the four recurring prices (Pro/Team, monthly/annual) and prints the env lines to copy. Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the four `STRIPE_PRICE_*` values.
   - NOWPayments crypto invoices: set `NOWPAYMENTS_API_KEY` and `NOWPAYMENTS_IPN_SECRET`. If either pair is omitted, that payment method is hidden and its routes redirect with `billing=unconfigured`.

### Deploying to Vercel

1. Import the GitHub repo in Vercel (framework: Next.js, install `bun install`, build `bun run build`).
2. Add the environment variables from `.env.local` to the Vercel project (`NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `PYRITE_INGEST_SECRET`, and the Stripe/NOWPayments values if billing is on).
3. Deploy `convex/` to production with `bunx convex deploy` and set the same Convex env vars on the production deployment (`CLERK_JWT_ISSUER_DOMAIN`, `PYRITE_INGEST_SECRET`).
4. Create a Clerk production instance and point its domain at the deployment; update the Clerk keys and issuer domain.
5. For Stripe, create a webhook endpoint at `https://<domain>/api/stripe/webhook` for `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`, then set `STRIPE_WEBHOOK_SECRET`. Enable the Stripe Customer Portal under Settings → Billing → Customer portal. For crypto, set `NOWPAYMENTS_API_KEY` and `NOWPAYMENTS_IPN_SECRET`; invoices use `https://<domain>/api/billing/crypto/webhook` as the IPN callback.

## Architecture

| Layer | Choice | Responsibility |
| --- | --- | --- |
| Web | Next.js 16 App Router | Landing page, Clerk-protected `/app`, trap route `/t/[...path]`, billing + Stripe/NOWPayments webhook routes, `public/shield.js` |
| Auth | Clerk | Console sessions, user ids as trap ownership, JWT template for Convex |
| Data | Convex | `traps`, `hits`, `subscriptions`; live dashboard query; plan limits; hit ingest |
| Payments | Stripe + NOWPayments | Stripe card subscriptions and customer portal; NOWPayments prepaid crypto invoices; signed webhooks synced into Convex |
| Trap engine | `lib/trap-content.ts` + `app/t/[...path]/route.ts` | Deterministic decoys, canary tokens, bounded tarpit, agent classification |

Key files:

- `app/t/[...path]/route.ts` — single catch-all route for every trap surface.
- `convex/schema.ts` — `sites`, `traps` (with optional verified `siteId`), `hits`, `subscriptions`.
- `lib/trap-content.ts` — decoy HTML/text/JSON generators and injection payloads.
- `convex/traps.ts` — owner-scoped CRUD and the live dashboard query.
- `convex/sites.ts` — domain claims and the DNS/HTTP ownership verification action.
- `convex/ingest.ts` — secret-gated hit/canary ingestion and step counters.
- `convex/billing.ts`, `convex/lib/plans.ts` — subscription sync, crypto orders, and plan limits.
- `app/api/billing/checkout|portal/route.ts` — Stripe checkout and customer portal.
- `app/api/billing/crypto/route.ts` — NOWPayments invoice creation.
- `app/api/billing/crypto/webhook/route.ts` — HMAC-verified NOWPayments IPN handler.
- `app/api/stripe/webhook/route.ts` — signature-verified Stripe subscription webhook handler.
- `components/console.tsx` — dark/light console with overview, traps, sites, hit feed, playground, deploy/bait, billing, settings.
- `public/shield.js` — zero-code bait injector.

### Agent classification

Hits record a `User-Agent` plus optional `X-Agent` / `X-Pyrite-Agent` headers. `Artex` is matched anywhere in the string; other common agents (Claude Code, Cursor, OpenAI agents, headless browsers, Python clients, CLI clients, crawlers) are labelled separately.

### Plans

| Plan | Price | Traps | Hit history |
| --- | --- | --- | --- |
| Free | $0 | 3 | 30 days |
| Pro | $19/mo or $190/yr | 25 | 90 days |
| Team | $79/mo or $790/yr | 100 | 1 year |
| Enterprise | Custom | Self-host under Apache-2.0 or contact the lab | — |

Trap limits and history windows are enforced in Convex. Annual billing is two months free. Stripe handles recurring card subscriptions and the customer portal; crypto invoices are prepaid terms (30 days monthly, 365 days annual) that expire unless paid again.

## Environment variables

See [`.env.example`](./.env.example) for the full list. Never commit `.env.local`.

## License

[Apache-2.0](./LICENSE). Pyrite is an experiment by Zapdev Labs and is not affiliated with ARTEX.
