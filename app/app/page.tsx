import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Console } from "@/components/console";
import "./console.css";

export const dynamic = "force-dynamic";

export default async function ConsolePage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const billingReady = Boolean(
    process.env.POLAR_ACCESS_TOKEN &&
      process.env.POLAR_PRODUCT_PRO_MONTHLY &&
      process.env.POLAR_PRODUCT_PRO_ANNUAL &&
      process.env.POLAR_PRODUCT_TEAM_MONTHLY &&
      process.env.POLAR_PRODUCT_TEAM_ANNUAL,
  );
  return <Console billingReady={billingReady} />;
}
