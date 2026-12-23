import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { trapKindValidator } from "./schema";
import { getOwnerPlan, PLAN_LIMITS } from "./lib/plans";

async function requireOwner(ctx: QueryCtx | MutationCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in");
  return identity.subject;
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  return base || "decoy";
}

async function ownedTrap(ctx: MutationCtx, id: Id<"traps">, ownerId: string) {
  const trap = await ctx.db.get(id);
  if (!trap || trap.ownerId !== ownerId) throw new Error("Trap not found");
  return trap;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    return await ctx.db
      .query("traps")
      .withIndex("by_owner", (q) => q.eq("ownerId", identity.subject))
      .order("desc")
      .collect();
  },
});

export const dashboard = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const ownerId = identity.subject;
    const plan = await getOwnerPlan(ctx, ownerId);
    const limits = PLAN_LIMITS[plan];
    const cutoff = Date.now() - limits.retentionDays * 24 * 60 * 60 * 1000;

    const traps = await ctx.db
      .query("traps")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .collect();

    const hits = await ctx.db
      .query("hits")
      .withIndex("by_owner_at", (q) => q.eq("ownerId", ownerId).gte("at", cutoff))
      .order("desc")
      .take(50);

    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const dayHits = await ctx.db
      .query("hits")
      .withIndex("by_owner_at", (q) => q.eq("ownerId", ownerId).gte("at", dayAgo))
      .take(500);

    const activeTraps = traps.filter((trap) => trap.active).length;
    const totalHits = traps.reduce((sum, trap) => sum + trap.hitsCount, 0);
    const canariesFired = traps.reduce((sum, trap) => sum + trap.canariesFired, 0);
    const stepsBurned = traps.reduce((sum, trap) => sum + trap.stepsBurned, 0);
    const avgStepsBurned = canariesFired > 0 ? Math.round((stepsBurned / canariesFired) * 10) / 10 : 0;

    return {
      plan,
      limits,
      traps,
      hits,
      stats: {
        activeTraps,
        totalHits,
        hits24h: dayHits.length,
        canariesFired,
        avgStepsBurned,
      },
    };
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    kind: trapKindValidator,
  },
  handler: async (ctx, args) => {
    const ownerId = await requireOwner(ctx);
    const name = args.name.trim().slice(0, 48);
    if (name.length < 2) throw new Error("Give the trap a name of at least 2 characters");

    const plan = await getOwnerPlan(ctx, ownerId);
    const limit = PLAN_LIMITS[plan].traps;
    const existing = await ctx.db
      .query("traps")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .collect();
    if (existing.length >= limit) {
      throw new Error(
        plan === "free"
          ? `Free plan includes ${limit} traps. Upgrade to Pro for ${PLAN_LIMITS.pro.traps}.`
          : `Limit reached: ${limit} traps on the ${PLAN_LIMITS[plan].label} plan.`,
      );
    }

    const base = slugify(name);
    let slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const taken = await ctx.db
        .query("traps")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (!taken) break;
      slug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const canaryToken = `py_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const id = await ctx.db.insert("traps", {
      ownerId,
      slug,
      name,
      kind: args.kind,
      active: true,
      canaryToken,
      createdAt: Date.now(),
      hitsCount: 0,
      canariesFired: 0,
      stepsBurned: 0,
    });

    return { id, slug };
  },
});

export const toggle = mutation({
  args: { id: v.id("traps") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwner(ctx);
    const trap = await ownedTrap(ctx, args.id, ownerId);
    await ctx.db.patch(trap._id, { active: !trap.active });
    return { active: !trap.active };
  },
});

export const remove = mutation({
  args: { id: v.id("traps") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwner(ctx);
    const trap = await ownedTrap(ctx, args.id, ownerId);
    const hits = await ctx.db
      .query("hits")
      .withIndex("by_trap", (q) => q.eq("trapId", trap._id))
      .collect();
    await Promise.all(hits.map((hit) => ctx.db.delete(hit._id)));
    await ctx.db.delete(trap._id);
    return null;
  },
});
