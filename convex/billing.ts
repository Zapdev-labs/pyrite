import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  CRYPTO_PLAN_DAYS,
  CRYPTO_PLAN_PRICES,
  getOwnerPlan,
  isPaidPlanId,
  isPlanId,
  PLAN_LIMITS,
} from "./lib/plans";
import { randomString } from "./lib/random";
import { secretsEqual } from "./lib/secrets";
import {
  billingIntervalValidator,
  billingProviderValidator,
  planValidator,
  subscriptionStatusValidator,
} from "./schema";

const MAX_OWNER_ID_LENGTH = 128;

function assertIngestSecret(provided: string): void {
  const expected = process.env.PYRITE_INGEST_SECRET;
  if (!expected || !secretsEqual(provided, expected)) {
    throw new Error("Unauthorized billing sync");
  }
}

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
      provider: sub?.provider ?? null,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      hasBillingPortal: Boolean(sub?.provider === "stripe" && sub.providerCustomerId),
    };
  },
});

export const getProviderCustomer = query({
  args: {
    secret: v.string(),
    ownerId: v.string(),
    provider: billingProviderValidator,
  },
  handler: async (ctx, args) => {
    assertIngestSecret(args.secret);
    const sub = await ctx.db
      .query("subscriptions")
      .withIndex("by_owner", (q) => q.eq("ownerId", args.ownerId))
      .unique();
    if (!sub || sub.provider !== args.provider) return null;
    return sub.providerCustomerId ?? null;
  },
});

export const getSubscriptionOwner = query({
  args: {
    secret: v.string(),
    provider: billingProviderValidator,
    providerSubscriptionId: v.string(),
  },
  handler: async (ctx, args) => {
    assertIngestSecret(args.secret);
    const sub = await ctx.db
      .query("subscriptions")
      .withIndex("by_provider_subscription", (q) =>
        q.eq("providerSubscriptionId", args.providerSubscriptionId),
      )
      .first();
    if (!sub || sub.provider !== args.provider) return null;
    return sub.ownerId;
  },
});

export const syncSubscription = mutation({
  args: {
    secret: v.string(),
    ownerId: v.string(),
    plan: planValidator,
    status: subscriptionStatusValidator,
    provider: billingProviderValidator,
    providerSubscriptionId: v.optional(v.string()),
    providerCustomerId: v.optional(v.string()),
    providerEventAt: v.optional(v.number()),
    currentPeriodEnd: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    assertIngestSecret(args.secret);
    if (!isPlanId(args.plan)) throw new Error("Unknown plan");
    if (!args.ownerId || args.ownerId.length > MAX_OWNER_ID_LENGTH) {
      throw new Error("Invalid owner");
    }

    const existing = await ctx.db
      .query("subscriptions")
      .withIndex("by_owner", (q) => q.eq("ownerId", args.ownerId))
      .unique();
    if (
      existing &&
      existing.providerEventAt !== undefined &&
      args.providerEventAt !== undefined &&
      args.providerEventAt < existing.providerEventAt
    ) {
      return null;
    }

    const fields = {
      ownerId: args.ownerId,
      plan: args.plan,
      status: args.status,
      provider: args.provider,
      ...(args.providerSubscriptionId !== undefined
        ? { providerSubscriptionId: args.providerSubscriptionId }
        : {}),
      ...(args.providerCustomerId !== undefined
        ? { providerCustomerId: args.providerCustomerId }
        : {}),
      ...(args.providerEventAt !== undefined
        ? { providerEventAt: args.providerEventAt }
        : {}),
      ...(args.currentPeriodEnd !== undefined
        ? { currentPeriodEnd: args.currentPeriodEnd }
        : {}),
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

export const createCryptoOrder = mutation({
  args: {
    secret: v.string(),
    ownerId: v.string(),
    plan: planValidator,
    interval: billingIntervalValidator,
  },
  handler: async (ctx, args) => {
    assertIngestSecret(args.secret);
    if (!isPaidPlanId(args.plan)) throw new Error("Unknown plan");
    if (!args.ownerId || args.ownerId.length > MAX_OWNER_ID_LENGTH) {
      throw new Error("Invalid owner");
    }

    let orderId = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = `py_${randomString(28)}`;
      const existing = await ctx.db
        .query("cryptoOrders")
        .withIndex("by_order_id", (q) => q.eq("orderId", candidate))
        .unique();
      if (!existing) {
        orderId = candidate;
        break;
      }
    }
    if (!orderId) throw new Error("Could not allocate crypto order");

    const amountCents = CRYPTO_PLAN_PRICES[args.plan][args.interval];
    await ctx.db.insert("cryptoOrders", {
      ownerId: args.ownerId,
      orderId,
      plan: args.plan,
      interval: args.interval,
      amountCents,
      status: "pending",
      createdAt: Date.now(),
    });
    return { orderId, amountCents };
  },
});

export const applyCryptoPayment = mutation({
  args: {
    secret: v.string(),
    orderId: v.string(),
    paymentId: v.string(),
    paymentStatus: v.string(),
    priceAmount: v.number(),
    priceCurrency: v.string(),
  },
  handler: async (ctx, args) => {
    assertIngestSecret(args.secret);
    const order = await ctx.db
      .query("cryptoOrders")
      .withIndex("by_order_id", (q) => q.eq("orderId", args.orderId))
      .unique();
    if (!order) throw new Error("Unknown crypto order");

    const status = args.paymentStatus.toLowerCase();
    const paymentId = args.paymentId || order.paymentId;

    if (status === "confirmed" || status === "finished") {
      if (
        args.priceCurrency.toLowerCase() !== "usd" ||
        !Number.isFinite(args.priceAmount) ||
        Math.abs(args.priceAmount - order.amountCents / 100) > 0.01
      ) {
        throw new Error("Payment amount mismatch");
      }
      if (!isPaidPlanId(order.plan)) throw new Error("Unknown plan");
      if (order.status === "paid") return { applied: true };

      const now = Date.now();
      const existing = await ctx.db
        .query("subscriptions")
        .withIndex("by_owner", (q) => q.eq("ownerId", order.ownerId))
        .unique();
      const extendFrom =
        existing?.provider === "crypto" &&
        existing.plan === order.plan &&
        typeof existing.currentPeriodEnd === "number" &&
        existing.currentPeriodEnd > now
          ? existing.currentPeriodEnd
          : now;
      const currentPeriodEnd = extendFrom + CRYPTO_PLAN_DAYS[order.interval] * 24 * 60 * 60 * 1000;

      const subscription = {
        ownerId: order.ownerId,
        plan: order.plan,
        status: "active" as const,
        provider: "crypto" as const,
        providerSubscriptionId: `crypto:${order.orderId}`,
        currentPeriodEnd,
        updatedAt: now,
      };
      if (existing) {
        await ctx.db.replace(existing._id, subscription);
      } else {
        await ctx.db.insert("subscriptions", subscription);
      }
      await ctx.db.patch(order._id, {
        status: "paid",
        paidAt: now,
        ...(paymentId ? { paymentId } : {}),
      });
      return { applied: true };
    }

    if (status === "partially_paid") {
      if (order.status === "pending") {
        await ctx.db.patch(order._id, {
          status: "partial",
          ...(paymentId ? { paymentId } : {}),
        });
      }
      return { applied: false };
    }

    if (status === "refunded") {
      await ctx.db.patch(order._id, {
        status: "refunded",
        ...(paymentId ? { paymentId } : {}),
      });
      const sub = await ctx.db
        .query("subscriptions")
        .withIndex("by_owner", (q) => q.eq("ownerId", order.ownerId))
        .unique();
      if (
        sub &&
        sub.provider === "crypto" &&
        sub.providerSubscriptionId === `crypto:${order.orderId}`
      ) {
        await ctx.db.patch(sub._id, { status: "revoked", updatedAt: Date.now() });
      }
      return { applied: false };
    }

    if (status === "failed" || status === "expired") {
      if (order.status === "pending") {
        await ctx.db.patch(order._id, {
          status: status === "failed" ? "failed" : "expired",
          ...(paymentId ? { paymentId } : {}),
        });
      }
      return { applied: false };
    }

    return { applied: false };
  },
});
