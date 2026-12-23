import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getConvex } from "@/lib/convex-server";
import {
  parseBillingInterval,
  parsePaidPlan,
  stripePriceId,
} from "@/lib/billing";
import { getStripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.redirect(`${origin}/sign-in?redirect_url=${encodeURIComponent(`${origin}/app`)}`);
  }

  const params = new URL(request.url).searchParams;
  const plan = parsePaidPlan(params.get("plan"));
  const interval = parseBillingInterval(params.get("interval"));
  if (!plan || !interval) {
    return NextResponse.json({ error: "Choose plan=pro|team and interval=month|year." }, { status: 400 });
  }

  const stripe = getStripe();
  const priceId = stripePriceId(plan, interval);
  if (!stripe || !priceId) {
    return NextResponse.redirect(`${origin}/app?billing=unconfigured`);
  }

  let customerId: string | null = null;
  const convex = getConvex();
  const ingestSecret = process.env.PYRITE_INGEST_SECRET;
  if (convex && ingestSecret) {
    try {
      customerId = await convex.query(api.billing.getProviderCustomer, {
        secret: ingestSecret,
        ownerId: userId,
        provider: "stripe",
      });
    } catch (error) {
      console.error("Stripe customer lookup failed", error);
    }
  }

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${origin}/app?billing=success`,
      cancel_url: `${origin}/app?billing=canceled`,
      client_reference_id: userId,
      metadata: { userId, plan, interval, source: "pyrite-console" },
      subscription_data: {
        metadata: { userId, plan, interval, source: "pyrite-console" },
      },
      ...(customerId ? { customer: customerId } : {}),
      allow_promotion_codes: true,
    });
    if (!session.url) throw new Error("Stripe did not return a checkout URL");
    return NextResponse.redirect(session.url, 303);
  } catch (error) {
    console.error("Stripe checkout failed", error);
    return NextResponse.redirect(`${origin}/app?billing=error`);
  }
}
