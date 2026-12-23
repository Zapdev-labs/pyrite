import { Webhooks } from "@polar-sh/nextjs";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";

const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

function productPlan(productId: string | undefined): "pro" | "team" | undefined {
  if (!productId) return undefined;
  if (
    productId === process.env.POLAR_PRODUCT_TEAM_MONTHLY ||
    productId === process.env.POLAR_PRODUCT_TEAM_ANNUAL
  ) {
    return "team";
  }
  if (
    productId === process.env.POLAR_PRODUCT_PRO_MONTHLY ||
    productId === process.env.POLAR_PRODUCT_PRO_ANNUAL
  ) {
    return "pro";
  }
  return undefined;
}

function normalizeStatus(eventType: string, raw: string): "active" | "canceled" | "past_due" | "revoked" {
  if (eventType === "subscription.revoked") return "revoked";
  if (raw === "active" || raw === "trialing") return "active";
  if (raw === "canceled") return "canceled";
  if (raw === "past_due" || raw === "unpaid") return "past_due";
  return "active";
}

export const POST = Webhooks({
  webhookSecret: process.env.POLAR_WEBHOOK_SECRET ?? "",
  onPayload: async (payload) => {
    if (!payload.type.startsWith("subscription.")) return;
    const secret = process.env.PYRITE_INGEST_SECRET;
    if (!secret) return;

    const data = payload.data as unknown as Record<string, unknown>;
    const customer = (data.customer ?? {}) as Record<string, unknown>;
    const metadata = (data.metadata ?? {}) as Record<string, unknown>;
    const customerMetadata = (customer.metadata ?? {}) as Record<string, unknown>;

    const ownerId =
      (typeof metadata.userId === "string" ? metadata.userId : undefined) ??
      (typeof customerMetadata.userId === "string" ? customerMetadata.userId : undefined) ??
      (typeof customer.external_id === "string" ? customer.external_id : undefined) ??
      (typeof data.external_customer_id === "string" ? data.external_customer_id : undefined);
    if (!ownerId) return;

    const productId =
      (typeof data.product_id === "string" ? data.product_id : undefined) ??
      (typeof (data.product as Record<string, unknown> | undefined)?.id === "string"
        ? ((data.product as Record<string, unknown>).id as string)
        : undefined);
    const planFromMetadata = metadata.plan === "team" ? "team" : metadata.plan === "pro" ? "pro" : undefined;
    const plan = planFromMetadata ?? productPlan(productId) ?? "pro";

    const rawPeriodEnd = data.current_period_end;
    const periodEnd =
      typeof rawPeriodEnd === "string"
        ? Date.parse(rawPeriodEnd)
        : typeof rawPeriodEnd === "number"
          ? rawPeriodEnd
          : undefined;

    const customerId =
      (typeof data.customer_id === "string" ? data.customer_id : undefined) ??
      (typeof customer.id === "string" ? customer.id : undefined);

    await convex.mutation(api.billing.syncSubscription, {
      secret,
      ownerId,
      plan,
      status: normalizeStatus(payload.type, String(data.status ?? "active")),
      polarSubscriptionId: typeof data.id === "string" ? data.id : undefined,
      polarCustomerId: customerId,
      currentPeriodEnd: periodEnd && Number.isFinite(periodEnd) ? periodEnd : undefined,
    });
  },
});
