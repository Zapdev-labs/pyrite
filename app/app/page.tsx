import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Console } from "@/components/console";
import { cryptoBillingReady, stripeBillingReady } from "@/lib/billing";
import "./console.css";

export const dynamic = "force-dynamic";

export default async function ConsolePage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  return <Console stripeReady={stripeBillingReady()} cryptoReady={cryptoBillingReady()} />;
}
