import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getOwnerPlan, PLAN_LIMITS, isPlanId } from "./lib/plans";
import { planValidator, subscriptionStatusValidator } from "./schema";
import { secretsEqual } from "./lib/secrets";

export const getPlan = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const ownerId = identity.subject;
    const plan = await getOwnerPlan(ctx, ownerId);
    const sub = await ctx.db
      .query("subscriptions")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .unique();
    return {
      plan,
      limits: PLAN_LIMITS[plan],
      status: plan === "free" ? "free" : (sub?.status ?? "active"),
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      hasBillingPortal: Boolean(sub?.polarCustomerId),
    };
  },
});

export const syncSubscription = mutation({
  args: {
    secret: v.string(),
    ownerId: v.string(),
    plan: planValidator,
    status: subscriptionStatusValidator,
    polarSubscriptionId: v.optional(v.string()),
    polarCustomerId: v.optional(v.string()),
    currentPeriodEnd: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const expected = process.env.PYRITE_INGEST_SECRET;
    if (!expected || !secretsEqual(args.secret, expected)) {
      throw new Error("Unauthorized billing sync");
    }
    if (!isPlanId(args.plan)) throw new Error("Unknown plan");

    const existing = await ctx.db
      .query("subscriptions")
      .withIndex("by_owner", (q) => q.eq("ownerId", args.ownerId))
      .unique();

    const fields = {
      ownerId: args.ownerId,
      plan: args.plan,
      status: args.status,
      ...(args.polarSubscriptionId !== undefined ? { polarSubscriptionId: args.polarSubscriptionId } : {}),
      ...(args.polarCustomerId !== undefined ? { polarCustomerId: args.polarCustomerId } : {}),
      ...(args.currentPeriodEnd !== undefined ? { currentPeriodEnd: args.currentPeriodEnd } : {}),
      updatedAt: Date.now(),
    };

    if (existing) {
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("subscriptions", fields);
    }
    return null;
  },
});
