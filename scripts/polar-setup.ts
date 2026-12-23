/**
 * Creates the Pyrite catalog (Pro + Team, monthly + annual) in a Polar
 * organization and prints the env lines to add to .env.local / Vercel.
 *
 * Usage:
 *   POLAR_ACCESS_TOKEN=polar_oat_... POLAR_ENVIRONMENT=sandbox bun scripts/polar-setup.ts
 *
 * Uses the organization access token's default organization.
 */
import { createPolar } from "@polar-sh/sdk/2026-10";

const token = process.env.POLAR_ACCESS_TOKEN;
if (!token) {
  console.error("Set POLAR_ACCESS_TOKEN to an organization access token with products:write.");
  process.exit(1);
}

const environment = process.env.POLAR_ENVIRONMENT === "production" ? "production" : "sandbox";
const polar = createPolar({ accessToken: token, environment });

const catalog = [
  {
    env: "POLAR_PRODUCT_PRO_MONTHLY",
    name: "Pyrite Pro — Monthly",
    description:
      "25 decoy traps, 90-day hit history, every injection channel, priority email support.",
    interval: "month" as const,
    amount: 1900,
    metadata: { plan: "pro", interval: "month", product: "pyrite" },
  },
  {
    env: "POLAR_PRODUCT_PRO_ANNUAL",
    name: "Pyrite Pro — Annual",
    description:
      "25 decoy traps, 90-day hit history, every injection channel, priority email support. Two months free.",
    interval: "year" as const,
    amount: 19000,
    metadata: { plan: "pro", interval: "year", product: "pyrite" },
  },
  {
    env: "POLAR_PRODUCT_TEAM_MONTHLY",
    name: "Pyrite Team — Monthly",
    description: "100 decoy traps, 1-year hit history, everything in Pro, priority support.",
    interval: "month" as const,
    amount: 7900,
    metadata: { plan: "team", interval: "month", product: "pyrite" },
  },
  {
    env: "POLAR_PRODUCT_TEAM_ANNUAL",
    name: "Pyrite Team — Annual",
    description:
      "100 decoy traps, 1-year hit history, everything in Pro, priority support. Two months free.",
    interval: "year" as const,
    amount: 79000,
    metadata: { plan: "team", interval: "year", product: "pyrite" },
  },
];

const lines: string[] = [
  "Environment: " + environment,
  "",
  "# Add these to .env.local and Vercel:",
];

for (const item of catalog) {
  const product = await polar.products.create({
    name: item.name,
    description: item.description,
    visibility: "public",
    recurring_interval: item.interval,
    prices: [{ amount_type: "fixed", price_amount: item.amount, price_currency: "usd" }],
    metadata: item.metadata,
  });
  lines.push(`${item.env}=${product.id}`);
  console.log(`Created ${item.name} (${product.id})`);
}

console.log("\n" + lines.join("\n"));
