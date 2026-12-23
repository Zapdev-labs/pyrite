export type PaidPlan = "pro" | "team";
export type BillingInterval = "month" | "year";

export const STRIPE_PRICE_ENV: Record<PaidPlan, Record<BillingInterval, string>> = {
  pro: {
    month: "STRIPE_PRICE_PRO_MONTHLY",
    year: "STRIPE_PRICE_PRO_ANNUAL",
  },
  team: {
    month: "STRIPE_PRICE_TEAM_MONTHLY",
    year: "STRIPE_PRICE_TEAM_ANNUAL",
  },
};

export function parsePaidPlan(value: string | null): PaidPlan | null {
  return value === "pro" || value === "team" ? value : null;
}

export function parseBillingInterval(value: string | null): BillingInterval | null {
  return value === "month" || value === "year" ? value : null;
}

export function stripePriceId(plan: PaidPlan, interval: BillingInterval): string | undefined {
  return process.env[STRIPE_PRICE_ENV[plan][interval]] || undefined;
}

export function priceToPlanInterval(
  priceId: string | undefined,
): { plan: PaidPlan; interval: BillingInterval } | undefined {
  if (!priceId) return undefined;
  for (const plan of ["pro", "team"] as const) {
    for (const interval of ["month", "year"] as const) {
      if (process.env[STRIPE_PRICE_ENV[plan][interval]] === priceId) {
        return { plan, interval };
      }
    }
  }
  return undefined;
}

export function stripeBillingReady(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      stripePriceId("pro", "month") &&
      stripePriceId("pro", "year") &&
      stripePriceId("team", "month") &&
      stripePriceId("team", "year"),
  );
}

export function cryptoBillingReady(): boolean {
  return Boolean(process.env.NOWPAYMENTS_API_KEY && process.env.NOWPAYMENTS_IPN_SECRET);
}
