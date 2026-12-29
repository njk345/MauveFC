"use client";
import Link from "next/link";
import type { ComponentProps, MouseEvent } from "react";
import { clubHref, clubSlugIn, mauveSlug } from "@/lib/club-path";

/** A link whose href is a page path, such as "/team/", inside the club. */
export default function ClubLink({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const address = clubHref(href),
    slug = clubSlugIn(address);
  if (!slug || slug === mauveSlug) return <Link href={address} {...props} />;
  // Other clubs have no page files to fetch. Change the address and let
  // ClubPages show the page.
  const { prefetch: _, replace: __, scroll: ___, onNavigate: ____, ...anchor } = props;
  return <a {...anchor} href={address} onClick={(event) => openPage(event, address, props.onClick)} />;
}

function openPage(
  event: MouseEvent<HTMLAnchorElement>,
  address: string,
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void,
) {
  onClick?.(event);
  if (
    event.defaultPrevented || event.button !== 0 || event.metaKey ||
    event.ctrlKey || event.shiftKey || event.altKey ||
    (event.currentTarget.target && event.currentTarget.target !== "_self")
  )
    return;
  event.preventDefault();
  window.history.pushState(null, "", address);
  const { hash } = window.location;
  // Wait for the new page to render before moving to it.
  setTimeout(() => {
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: "instant" });
  }, 50);
}
