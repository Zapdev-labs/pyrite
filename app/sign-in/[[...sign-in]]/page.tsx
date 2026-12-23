import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { AuthRedirect } from "@/components/auth-redirect";

export default function SignInPage() {
  return (
    <main className="auth-page">
      <AuthRedirect />
      <Link className="auth-brand" href="/">
        Pyrite <small>by Zapdev Labs</small>
      </Link>
      <SignIn forceRedirectUrl="/app" fallbackRedirectUrl="/app" />
      <Link className="auth-back" href="/">
        ← Back to the landing page
      </Link>
    </main>
  );
}
