import type { QueryCtx } from "../_generated/server";

export type PlanId = "free" | "pro" | "team";
export type PlanStatus = "active" | "canceled" | "past_due" | "revoked";

export const PLAN_LIMITS = {
  free: { traps: 3, retentionDays: 30, label: "Free" },
  pro: { traps: 25, retentionDays: 90, label: "Pro" },
  team: { traps: 100, retentionDays: 365, label: "Team" },
} as const satisfies Record<PlanId, { traps: number; retentionDays: number; label: string }>;

export function isPlanId(value: string): value is PlanId {
  return value === "free" || value === "pro" || value === "team";
}

export type PaidPlanId = "pro" | "team";
export type BillingInterval = "month" | "year";

export function isPaidPlanId(value: string): value is PaidPlanId {
  return value === "pro" || value === "team";
}

export const CRYPTO_PLAN_PRICES: Record<PaidPlanId, Record<BillingInterval, number>> = {
  pro: { month: 1900, year: 19000 },
  team: { month: 7900, year: 79000 },
};

export const CRYPTO_PLAN_DAYS: Record<BillingInterval, number> = {
  month: 30,
  year: 365,
};

export async function getOwnerPlan(
  ctx: { db: QueryCtx["db"] },
  ownerId: string,
): Promise<PlanId> {
  const sub = await ctx.db
    .query("subscriptions")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .unique();
  if (!sub || sub.plan === "free") return "free";
  const withinPeriod =
    typeof sub.currentPeriodEnd === "number" &&
    Number.isFinite(sub.currentPeriodEnd) &&
    sub.currentPeriodEnd > Date.now();
  if (!withinPeriod) return "free";
  if (sub.status === "active" || sub.status === "canceled" || sub.status === "past_due") {
    return sub.plan;
  }
  return "free";
}
