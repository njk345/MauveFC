import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { mauveSlug } from "@/lib/club-path";

export const metadata: Metadata = {
  title: {
    default: "Mauve FC — Thursday nights. Mauve forever.",
    template: "%s · Mauve FC",
  },
  description:
    "Mauve FC: a Brooklyn football club. Fixtures, results, the squad, and season stats.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: { capable: true, title: "Mauve FC", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
};
export function generateStaticParams() {
  return [{ club: mauveSlug }];
}
export default async function ClubLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ club: string }>;
}) {
  if ((await params).club !== mauveSlug) notFound();
  return children;
}
