import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { parseBillingInterval, parsePaidPlan } from "@/lib/billing";
import { getConvex } from "@/lib/convex-server";

export const dynamic = "force-dynamic";

const ORDER_NAMES = {
  pro: { month: "Pyrite Pro — Monthly", year: "Pyrite Pro — Annual" },
  team: { month: "Pyrite Team — Monthly", year: "Pyrite Team — Annual" },
} as const;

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

  const apiKey = process.env.NOWPAYMENTS_API_KEY;
  const ingestSecret = process.env.PYRITE_INGEST_SECRET;
  const convex = getConvex();
  if (!apiKey || !process.env.NOWPAYMENTS_IPN_SECRET || !ingestSecret || !convex) {
    return NextResponse.redirect(`${origin}/app?billing=unconfigured`);
  }

  try {
    const order = await convex.mutation(api.billing.createCryptoOrder, {
      secret: ingestSecret,
      ownerId: userId,
      plan,
      interval,
    });

    const apiBase = (process.env.NOWPAYMENTS_API_URL || "https://api.nowpayments.io/v1").replace(
      /\/+$/,
      "",
    );
    const response = await fetch(`${apiBase}/invoice`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        price_amount: order.amountCents / 100,
        price_currency: "usd",
        order_id: order.orderId,
        order_description: ORDER_NAMES[plan][interval],
        ipn_callback_url: `${origin}/api/billing/crypto/webhook`,
        success_url: `${origin}/app?billing=crypto-pending`,
        cancel_url: `${origin}/app?billing=canceled`,
      }),
    });

    const invoice = (await response.json().catch(() => null)) as
      | { invoice_url?: unknown; message?: unknown }
      | null;
    if (!response.ok || !invoice || typeof invoice.invoice_url !== "string") {
      console.error("NOWPayments invoice creation failed", response.status, invoice?.message);
      return NextResponse.redirect(`${origin}/app?billing=error`);
    }
    return NextResponse.redirect(invoice.invoice_url, 303);
  } catch (error) {
    console.error("Crypto checkout failed", error);
    return NextResponse.redirect(`${origin}/app?billing=error`);
  }
}
