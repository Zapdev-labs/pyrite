import { v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { randomString } from "./lib/random";

const DOMAIN_PATTERN =
  /^(?=.{4,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
const MAX_SITES_PER_OWNER = 10;
const VERIFY_COOLDOWN_MS = 5000;
const RESERVED_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}

function isValidDomain(domain: string): boolean {
  if (!DOMAIN_PATTERN.test(domain)) return false;
  if (RESERVED_SUFFIXES.some((suffix) => domain.endsWith(suffix))) return false;
  // Reject IPv4 literals such as 127.0.0.1 and other all-numeric TLDs.
  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  return /[a-z]/.test(tld);
}

async function requireOwner(ctx: QueryCtx | MutationCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in");
  return identity.subject;
}

async function withTimeout<T>(timeoutMs: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function readTextLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const remaining = maxBytes - total;
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function dnsQuery(domain: string, type: "TXT" | "A" | "AAAA"): Promise<unknown[] | null> {
  try {
    return await withTimeout(6000, async (signal) => {
      const response = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`,
        { headers: { accept: "application/dns-json" }, signal },
      );
      if (!response.ok) return [];
      const text = await readTextLimited(response, 100_000);
      const payload: unknown = JSON.parse(text);
      if (!payload || typeof payload !== "object" || !("Answer" in payload)) return [];
      const answers = payload.Answer;
      return Array.isArray(answers) ? answers : [];
    });
  } catch {
    return null;
  }
}

function parseIpv4(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

function isPrivateIp(address: string): boolean {
  const ip = address.trim().toLowerCase();
  if (ip.includes(":")) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("::ffff:")) return isPrivateIp(ip.slice(7));
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(ip)) return true;
    if (ip.startsWith("ff")) return true;
    return false;
  }
  const octets = parseIpv4(ip);
  if (!octets) return false;
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

async function domainResolvesPublicly(domain: string): Promise<boolean> {
  const [ipv4, ipv6] = await Promise.all([dnsQuery(domain, "A"), dnsQuery(domain, "AAAA")]);
  const answers = [...(ipv4 ?? []), ...(ipv6 ?? [])];
  const addresses: string[] = [];
  for (const answer of answers) {
    if (!answer || typeof answer !== "object") continue;
    if (!("type" in answer) || !("data" in answer)) continue;
    if ((answer.type === 1 || answer.type === 28) && typeof answer.data === "string") {
      addresses.push(answer.data);
    }
  }
  if (addresses.length === 0) return false;
  return addresses.every((address) => !isPrivateIp(address));
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    return await ctx.db
      .query("sites")
      .withIndex("by_owner", (q) => q.eq("ownerId", identity.subject))
      .order("desc")
      .collect();
  },
});

export const add = mutation({
  args: { domain: v.string() },
  handler: async (ctx, args) => {
    const ownerId = await requireOwner(ctx);
    const domain = normalizeDomain(args.domain);
    if (!isValidDomain(domain)) {
      throw new Error("Enter a domain like acme.com — no scheme, path, or port.");
    }

    const existing = await ctx.db
      .query("sites")
      .withIndex("by_domain", (q) => q.eq("domain", domain))
      .unique();
    if (existing) {
      if (existing.ownerId !== ownerId) {
        throw new Error("That domain is already claimed by another account.");
      }
      return {
        id: existing._id,
        domain: existing.domain,
        token: existing.verificationToken,
        verified: Boolean(existing.verifiedAt),
      };
    }

    const owned = await ctx.db
      .query("sites")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .collect();
    if (owned.length >= MAX_SITES_PER_OWNER) {
      throw new Error(`Limit reached: ${MAX_SITES_PER_OWNER} sites per account.`);
    }

    const token = `pyv_${randomString(24)}`;
    const id = await ctx.db.insert("sites", {
      ownerId,
      domain,
      verificationToken: token,
      createdAt: Date.now(),
    });
    return { id, domain, token, verified: false };
  },
});

export const remove = mutation({
  args: { id: v.id("sites") },
  handler: async (ctx, args) => {
    const ownerId = await requireOwner(ctx);
    const site = await ctx.db.get(args.id);
    if (!site || site.ownerId !== ownerId) throw new Error("Site not found");

    const traps = await ctx.db
      .query("traps")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .collect();
    await Promise.all(
      traps
        .filter((trap) => trap.siteId === args.id)
        .map((trap) => ctx.db.patch(trap._id, { siteId: undefined })),
    );
    await ctx.db.delete(args.id);
    return null;
  },
});

export const getForVerify = internalQuery({
  args: { id: v.id("sites"), ownerId: v.string() },
  handler: async (ctx, args) => {
    const site = await ctx.db.get(args.id);
    if (!site || site.ownerId !== args.ownerId) return null;
    return site;
  },
});

export const claimVerifyAttempt = internalMutation({
  args: { id: v.id("sites"), ownerId: v.string() },
  handler: async (ctx, args) => {
    const site = await ctx.db.get(args.id);
    if (!site || site.ownerId !== args.ownerId) return false;
    const now = Date.now();
    if (site.lastVerifyAt !== undefined && now - site.lastVerifyAt < VERIFY_COOLDOWN_MS) {
      return false;
    }
    await ctx.db.patch(args.id, { lastVerifyAt: now });
    return true;
  },
});

export const markVerified = internalMutation({
  args: { id: v.id("sites"), ownerId: v.string(), method: v.union(v.literal("dns"), v.literal("http")) },
  handler: async (ctx, args) => {
    const site = await ctx.db.get(args.id);
    if (!site || site.ownerId !== args.ownerId) throw new Error("Site not found");
    await ctx.db.patch(args.id, {
      verifiedAt: Date.now(),
      verificationMethod: args.method,
    });
    return null;
  },
});

export const verify = action({
  args: { id: v.id("sites") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { verified: false, message: "Sign in first." };

    const site = await ctx.runQuery(internal.sites.getForVerify, {
      id: args.id,
      ownerId: identity.subject,
    });
    if (!site) return { verified: false, message: "Site not found." };
    if (site.verifiedAt) return { verified: true, message: "Already verified." };

    const allowed = await ctx.runMutation(internal.sites.claimVerifyAttempt, {
      id: site._id,
      ownerId: identity.subject,
    });
    if (!allowed) {
      return { verified: false, message: "A verification check ran recently. Wait a few seconds and try again." };
    }

    const expected = `pyrite-verify=${site.verificationToken}`;
    let method: "dns" | "http" | null = null;

    const txtAnswers = await dnsQuery(`_pyrite.${site.domain}`, "TXT");
    if (txtAnswers) {
      const matched = txtAnswers.some((answer: unknown) => {
        if (!answer || typeof answer !== "object" || !("data" in answer)) return false;
        if (typeof answer.data !== "string") return false;
        return answer.data
          .replaceAll('"', "")
          .split(/\s+/)
          .includes(expected);
      });
      if (matched) method = "dns";
    }

    if (!method) {
      try {
        if (await domainResolvesPublicly(site.domain)) {
          const verifiedViaHttp = await withTimeout(6000, async (signal) => {
            const response = await fetch(`https://${site.domain}/.well-known/pyrite-verify.txt`, {
              redirect: "manual",
              signal,
            });
            if (!response.ok) return false;
            const text = await readTextLimited(response, 1000);
            return text.includes(expected);
          });
          if (verifiedViaHttp) method = "http";
        }
      } catch {
        // HTTP check failed; report the verification instructions again below.
      }
    }

    if (!method) {
      return {
        verified: false,
        message:
          "No matching record found yet. Add the TXT record or verification file, wait for DNS to propagate, then try again.",
      };
    }

    await ctx.runMutation(internal.sites.markVerified, {
      id: site._id,
      ownerId: identity.subject,
      method,
    });
    return { verified: true, message: `Domain verified via ${method.toUpperCase()}.` };
  },
});
