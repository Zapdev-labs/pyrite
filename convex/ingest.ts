import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { hitStateValidator } from "./schema";
import { secretsEqual } from "./lib/secrets";

export const recordHit = mutation({
  args: {
    secret: v.string(),
    slug: v.string(),
    path: v.string(),
    method: v.string(),
    ua: v.string(),
    agent: v.string(),
    state: hitStateValidator,
    canary: v.boolean(),
  },
  handler: async (ctx, args) => {
    const expected = process.env.PYRITE_INGEST_SECRET;
    if (!expected || !secretsEqual(args.secret, expected)) {
      throw new Error("Unauthorized ingest");
    }

    const trap = await ctx.db
      .query("traps")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!trap) return null;
    if (!trap.active) {
      return { active: false, kind: trap.kind, slug: trap.slug, canaryToken: trap.canaryToken };
    }

    await ctx.db.insert("hits", {
      trapId: trap._id,
      ownerId: trap.ownerId,
      slug: trap.slug,
      path: args.path.slice(0, 300),
      method: args.method.slice(0, 8),
      agent: args.agent.slice(0, 40),
      state: args.state,
      ua: args.ua.slice(0, 240),
      at: Date.now(),
      canary: args.canary,
    });

    const stepBump = args.state === "hooked" ? 6 : args.state === "tarpitted" ? 4 : 1;
    await ctx.db.patch(trap._id, {
      hitsCount: trap.hitsCount + 1,
      canariesFired: trap.canariesFired + (args.canary ? 1 : 0),
      stepsBurned: trap.stepsBurned + stepBump,
    });

    return { active: true, kind: trap.kind, slug: trap.slug, canaryToken: trap.canaryToken };
  },
});
