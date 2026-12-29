import Link from "next/link";
import type { ComponentProps } from "react";
import { clubHref } from "@/lib/club-path";

/** A link whose href is a page path, such as "/team/", inside the club. */
export default function ClubLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return <Link href={clubHref(href)} {...props} />;
}
