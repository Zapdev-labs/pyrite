import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ClerkProvider } from "@clerk/nextjs";
import { ConvexClientProvider } from "@/components/convex-client-provider";
import { ClerkCookieSync } from "@/components/clerk-cookie-sync";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pyrite — Fool's gold for autonomous attackers",
  description:
    "Pyrite is an open-source deception layer for teams defending against autonomous pentesters like Artex. Believable decoys, signed prompt injections, and a ledger of wasted agent steps.",
  metadataBase: new URL("https://pyrite.zapdev.link"),
  openGraph: {
    title: "Pyrite — Fool's gold for autonomous attackers",
    description:
      "Believable decoys, prompt injections in every channel, and a trail of fake findings that leads nowhere near your real stack.",
    type: "website",
    url: "/",
    siteName: "Pyrite",
    images: [
      {
        url: "/og-card.png",
        width: 1200,
        height: 630,
        alt: "Pyrite — Fool's gold for autonomous attackers",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Pyrite — Fool's gold for autonomous attackers",
    description:
      "Believable decoys, prompt injections in every channel, and a trail of fake findings that leads nowhere near your real stack.",
    images: ["/og-card.png"],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!}>
      <html lang="en">
        <head>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link
            href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Schibsted+Grotesk:wght@400;500;600;700&family=Young+Serif&display=swap"
            rel="stylesheet"
          />
        </head>
        <body>
          <ClerkCookieSync />
          <ConvexClientProvider>{children}</ConvexClientProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
