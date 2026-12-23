import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getConvex } from "@/lib/convex-server";
import { verifyNowPaymentsSignature } from "@/lib/nowpayments";

export const dynamic = "force-dynamic";

const TERMINAL_STATUSES: Record<string, true> = {
  confirmed: true,
  finished: true,
  partially_paid: true,
  refunded: true,
  failed: true,
  expired: true,
};

export async function POST(request: Request) {
  const ipnSecret = process.env.NOWPAYMENTS_IPN_SECRET;
  if (!ipnSecret) return new NextResponse("Not configured", { status: 500 });

  const rawBody = await request.text();
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const signature = request.headers.get("x-nowpayments-sig") ?? "";
  if (!verifyNowPaymentsSignature(payload, signature, ipnSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const body = payload as Record<string, unknown>;
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  const paymentStatus = typeof body.payment_status === "string" ? body.payment_status : "";
  if (!orderId || !paymentStatus) {
    return NextResponse.json({ ok: true, ignored: true });
  }
  if (!TERMINAL_STATUSES[paymentStatus.toLowerCase()]) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const ingestSecret = process.env.PYRITE_INGEST_SECRET;
  const convex = getConvex();
  if (!ingestSecret || !convex) {
    return new NextResponse("Billing sync not configured", { status: 500 });
  }

  const paymentId =
    typeof body.payment_id === "string" || typeof body.payment_id === "number"
      ? String(body.payment_id)
      : "";
  const rawAmount =
    typeof body.price_amount === "number" ? body.price_amount : Number(body.price_amount);
  const priceCurrency = typeof body.price_currency === "string" ? body.price_currency : "usd";
  const priceAmount = Number.isFinite(rawAmount) ? rawAmount : 0;

  try {
    await convex.mutation(api.billing.applyCryptoPayment, {
      secret: ingestSecret,
      orderId,
      paymentId,
      paymentStatus,
      priceAmount,
      priceCurrency,
    });
  } catch (error) {
    console.error("Crypto payment sync failed", error);
    return new NextResponse("Sync failed", { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
