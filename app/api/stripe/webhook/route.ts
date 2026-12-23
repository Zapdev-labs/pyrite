import type Stripe from "stripe";
import { api } from "@/convex/_generated/api";
import { getConvex } from "@/lib/convex-server";
import { priceToPlanInterval } from "@/lib/billing";
import { getStripe } from "@/lib/stripe";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SUBSCRIPTION_EVENTS: Record<string, true> = {
  "customer.subscription.created": true,
  "customer.subscription.updated": true,
  "customer.subscription.deleted": true,
};

function normalizeStatus(
  eventType: string,
  stripeStatus: string,
): "active" | "canceled" | "past_due" | "revoked" {
  if (eventType === "customer.subscription.deleted") return "revoked";
  if (stripeStatus === "active" || stripeStatus === "trialing") return "active";
  if (stripeStatus === "past_due" || stripeStatus === "unpaid") return "past_due";
  if (stripeStatus === "canceled") return "canceled";
  return "revoked";
}

function subscriptionPeriodEnd(subscription: Stripe.Subscription): number | undefined {
  const itemEnds = (subscription.items?.data ?? [])
    .map((item) => item.current_period_end)
    .filter((end) => typeof end === "number" && Number.isFinite(end));
  if (itemEnds.length > 0) return Math.max(...itemEnds) * 1000;
  const legacy = (subscription as unknown as { current_period_end?: unknown }).current_period_end;
  return typeof legacy === "number" && Number.isFinite(legacy) ? legacy * 1000 : undefined;
}

function customerIdOf(subscription: Stripe.Subscription): string | undefined {
  const customer = subscription.customer;
  if (typeof customer === "string") return customer;
  if (customer && typeof customer === "object" && "id" in customer) {
    return typeof customer.id === "string" ? customer.id : undefined;
  }
  return undefined;
}

function ownerIdFromMetadata(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  return trimmed;
}

export async function POST(request: Request) {
  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !webhookSecret) {
    return new NextResponse("Stripe webhook not configured", { status: 500 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return new NextResponse("Missing signature", { status: 400 });

  const rawBody = await request.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (error) {
    console.error("Stripe signature verification failed", error);
    return new NextResponse("Invalid signature", { status: 400 });
  }

  if (!SUBSCRIPTION_EVENTS[event.type]) {
    return NextResponse.json({ received: true });
  }

  const subscription = event.data.object as Stripe.Subscription;
  const priceMatch = (subscription.items?.data ?? [])
    .map((item) => priceToPlanInterval(item.price?.id))
    .find((match): match is NonNullable<typeof match> => Boolean(match));
  if (!priceMatch) {
    return NextResponse.json({ received: true });
  }

  const ingestSecret = process.env.PYRITE_INGEST_SECRET;
  const convex = getConvex();
  if (!ingestSecret || !convex) {
    return new NextResponse("Billing sync not configured", { status: 500 });
  }

  let ownerId = ownerIdFromMetadata(subscription.metadata?.userId);
  if (!ownerId) {
    try {
      const found = await convex.query(api.billing.getSubscriptionOwner, {
        secret: ingestSecret,
        provider: "stripe",
        providerSubscriptionId: subscription.id,
      });
      ownerId = ownerIdFromMetadata(found ?? undefined);
    } catch (error) {
      console.error("Stripe owner lookup failed", error);
      return new NextResponse("Owner lookup failed", { status: 500 });
    }
  }
  if (!ownerId) {
    return NextResponse.json({ received: true });
  }

  const status = normalizeStatus(event.type, subscription.status);
  const periodEnd = subscriptionPeriodEnd(subscription);
  const customerId = customerIdOf(subscription);

  try {
    await convex.mutation(api.billing.syncSubscription, {
      secret: ingestSecret,
      ownerId,
      plan: priceMatch.plan,
      status,
      provider: "stripe",
      providerSubscriptionId: subscription.id,
      providerEventAt: event.created * 1000,
      ...(customerId ? { providerCustomerId: customerId } : {}),
      ...(periodEnd !== undefined ? { currentPeriodEnd: periodEnd } : {}),
    });
  } catch (error) {
    console.error("Stripe subscription sync failed", error);
    return new NextResponse("Sync failed", { status: 500 });
  }

  return NextResponse.json({ received: true });
}
