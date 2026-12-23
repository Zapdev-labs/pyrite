import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { createPolar } from "@polar-sh/sdk/2026-10";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.redirect(`${origin}/sign-in?redirect_url=${encodeURIComponent(`${origin}/app`)}`);
  }

  const accessToken = process.env.POLAR_ACCESS_TOKEN;
  if (!accessToken) {
    return NextResponse.redirect(`${origin}/app?billing=unconfigured`);
  }

  try {
    const polar = createPolar({
      accessToken,
      environment: process.env.POLAR_ENVIRONMENT === "production" ? "production" : "sandbox",
    });
    const session = await polar.customerSessions.create({
      external_customer_id: userId,
      return_url: `${origin}/app`,
    });
    return NextResponse.redirect(session.customer_portal_url, 303);
  } catch (error) {
    console.error("Polar portal failed", error);
    return NextResponse.redirect(`${origin}/app?billing=error`);
  }
}
