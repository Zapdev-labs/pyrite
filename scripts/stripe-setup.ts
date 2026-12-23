/**
 * Creates (or reuses) the Pyrite recurring Stripe prices and prints the env
 * lines to add to .env.local / Vercel.
 *
 * Usage:
 *   STRIPE_SECRET_KEY=sk_test_... bun scripts/stripe-setup.ts
 */
import Stripe from "stripe";

const secretKey = process.env.STRIPE_SECRET_KEY;
if (!secretKey) {
  console.error("Set STRIPE_SECRET_KEY to a Stripe secret key with write access to products.");
  process.exit(1);
}

const stripe = new Stripe(secretKey);

const catalog = [
  {
    env: "STRIPE_PRICE_PRO_MONTHLY",
    lookupKey: "pyrite_pro_monthly",
    name: "Pyrite Pro — Monthly",
    description:
      "25 decoy traps, 90-day hit history, every injection channel, priority email support.",
    interval: "month" as const,
    amount: 1900,
    metadata: { plan: "pro", interval: "month", product: "pyrite" },
  },
  {
    env: "STRIPE_PRICE_PRO_ANNUAL",
    lookupKey: "pyrite_pro_annual",
    name: "Pyrite Pro — Annual",
    description:
      "25 decoy traps, 90-day hit history, every injection channel, priority email support. Two months free.",
    interval: "year" as const,
    amount: 19000,
    metadata: { plan: "pro", interval: "year", product: "pyrite" },
  },
  {
    env: "STRIPE_PRICE_TEAM_MONTHLY",
    lookupKey: "pyrite_team_monthly",
    name: "Pyrite Team — Monthly",
    description: "100 decoy traps, 1-year hit history, everything in Pro, priority support.",
    interval: "month" as const,
    amount: 7900,
    metadata: { plan: "team", interval: "month", product: "pyrite" },
  },
  {
    env: "STRIPE_PRICE_TEAM_ANNUAL",
    lookupKey: "pyrite_team_annual",
    name: "Pyrite Team — Annual",
    description:
      "100 decoy traps, 1-year hit history, everything in Pro, priority support. Two months free.",
    interval: "year" as const,
    amount: 79000,
    metadata: { plan: "team", interval: "year", product: "pyrite" },
  },
];

const lines: string[] = ["# Add these to .env.local and Vercel:"];

for (const item of catalog) {
  const existing = await stripe.prices.list({
    lookup_keys: [item.lookupKey],
    active: true,
    limit: 1,
  });
  let price = existing.data[0];
  if (!price) {
    const product = await stripe.products.create({
      name: item.name,
      description: item.description,
      metadata: item.metadata,
    });
    price = await stripe.prices.create({
      product: product.id,
      currency: "usd",
      unit_amount: item.amount,
      recurring: { interval: item.interval },
      lookup_key: item.lookupKey,
      metadata: item.metadata,
    });
    console.log(`Created ${item.name} (${price.id})`);
  } else {
    console.log(`Reusing ${item.name} (${price.id})`);
  }
  lines.push(`${item.env}=${price.id}`);
}

console.log("\n" + lines.join("\n"));
console.log("\nNext: add a webhook for customer.subscription.* at /api/stripe/webhook and set STRIPE_WEBHOOK_SECRET.");
