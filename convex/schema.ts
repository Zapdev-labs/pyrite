import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const trapKindValidator = v.union(
  v.literal("env"),
  v.literal("admin"),
  v.literal("robots"),
  v.literal("canary"),
  v.literal("docs"),
  v.literal("game"),
);

export const hitStateValidator = v.union(
  v.literal("browsing"),
  v.literal("probing"),
  v.literal("hooked"),
  v.literal("tarpitted"),
);

export const planValidator = v.union(v.literal("free"), v.literal("pro"), v.literal("team"));

export const subscriptionStatusValidator = v.union(
  v.literal("active"),
  v.literal("canceled"),
  v.literal("past_due"),
  v.literal("revoked"),
);

export const billingProviderValidator = v.union(v.literal("stripe"), v.literal("crypto"));

export const billingIntervalValidator = v.union(v.literal("month"), v.literal("year"));

export const cryptoOrderStatusValidator = v.union(
  v.literal("pending"),
  v.literal("paid"),
  v.literal("partial"),
  v.literal("failed"),
  v.literal("expired"),
  v.literal("refunded"),
);

export default defineSchema({
  sites: defineTable({
    ownerId: v.string(),
    domain: v.string(),
    verificationToken: v.string(),
    verifiedAt: v.optional(v.number()),
    verificationMethod: v.optional(v.string()),
    lastVerifyAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_domain", ["domain"]),
  traps: defineTable({
    ownerId: v.string(),
    slug: v.string(),
    name: v.string(),
    kind: trapKindValidator,
    active: v.boolean(),
    canaryToken: v.string(),
    siteId: v.optional(v.id("sites")),
    createdAt: v.number(),
    hitsCount: v.number(),
    canariesFired: v.number(),
    stepsBurned: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_slug", ["slug"]),
  hits: defineTable({
    trapId: v.id("traps"),
    ownerId: v.string(),
    slug: v.string(),
    path: v.string(),
    method: v.string(),
    agent: v.string(),
    state: hitStateValidator,
    ua: v.string(),
    at: v.number(),
    canary: v.boolean(),
  })
    .index("by_owner_at", ["ownerId", "at"])
    .index("by_trap", ["trapId"]),
  subscriptions: defineTable({
    ownerId: v.string(),
    plan: planValidator,
    status: subscriptionStatusValidator,
    provider: v.optional(billingProviderValidator),
    providerSubscriptionId: v.optional(v.string()),
    providerCustomerId: v.optional(v.string()),
    providerEventAt: v.optional(v.number()),
    currentPeriodEnd: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_provider_subscription", ["providerSubscriptionId"]),
  cryptoOrders: defineTable({
    ownerId: v.string(),
    orderId: v.string(),
    plan: planValidator,
    interval: billingIntervalValidator,
    amountCents: v.number(),
    status: cryptoOrderStatusValidator,
    paymentId: v.optional(v.string()),
    invoiceId: v.optional(v.string()),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
  })
    .index("by_order_id", ["orderId"])
    .index("by_owner", ["ownerId"]),
});
