import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { createPolar } from "@polar-sh/sdk/2026-10";

const PRODUCTS: Record<"pro" | "team", Record<"month" | "year", string | undefined>> = {
  pro: {
    month: process.env.POLAR_PRODUCT_PRO_MONTHLY,
    year: process.env.POLAR_PRODUCT_PRO_ANNUAL,
  },
  team: {
    month: process.env.POLAR_PRODUCT_TEAM_MONTHLY,
    year: process.env.POLAR_PRODUCT_TEAM_ANNUAL,
  },
};

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.redirect(`${origin}/sign-in?redirect_url=${encodeURIComponent(`${origin}/app`)}`);
  }

  const params = new URL(request.url).searchParams;
  const plan = params.get("plan");
  const interval = params.get("interval");
  if ((plan !== "pro" && plan !== "team") || (interval !== "month" && interval !== "year")) {
    return NextResponse.json({ error: "Choose plan=pro|team and interval=month|year." }, { status: 400 });
  }

  const productId = PRODUCTS[plan][interval];
  const accessToken = process.env.POLAR_ACCESS_TOKEN;
  if (!productId || !accessToken) {
    return NextResponse.redirect(`${origin}/app?billing=unconfigured`);
  }

  try {
    const polar = createPolar({
      accessToken,
      environment: process.env.POLAR_ENVIRONMENT === "production" ? "production" : "sandbox",
    });
    const checkout = await polar.checkouts.create({
      products: [productId],
      success_url: `${origin}/app?billing=success`,
      return_url: `${origin}/app`,
      external_customer_id: userId,
      metadata: { userId, plan, source: "pyrite-console" },
    });
    return NextResponse.redirect(checkout.url, 303);
  } catch (error) {
    console.error("Polar checkout failed", error);
    return NextResponse.redirect(`${origin}/app?billing=error`);
  }
}
