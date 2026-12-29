import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { mauveSlug } from "@/lib/club-path";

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
