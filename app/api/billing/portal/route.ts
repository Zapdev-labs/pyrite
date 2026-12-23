import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getConvex } from "@/lib/convex-server";
import { getStripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.redirect(`${origin}/sign-in?redirect_url=${encodeURIComponent(`${origin}/app`)}`);
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.redirect(`${origin}/app?billing=unconfigured`);
  }

  const convex = getConvex();
  const ingestSecret = process.env.PYRITE_INGEST_SECRET;
  if (!convex || !ingestSecret) {
    return NextResponse.redirect(`${origin}/app?billing=unconfigured`);
  }

  let customerId: string | null = null;
  try {
    customerId = await convex.query(api.billing.getProviderCustomer, {
      secret: ingestSecret,
      ownerId: userId,
      provider: "stripe",
    });
  } catch (error) {
    console.error("Stripe customer lookup failed", error);
    return NextResponse.redirect(`${origin}/app?billing=error`);
  }
  if (!customerId) {
    return NextResponse.redirect(`${origin}/app?billing=no-portal`);
  }

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${origin}/app?view=billing`,
    });
    return NextResponse.redirect(session.url, 303);
  } catch (error) {
    console.error("Stripe portal failed", error);
    return NextResponse.redirect(`${origin}/app?billing=error`);
  }
}
