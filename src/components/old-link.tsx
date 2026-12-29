"use client";
import { useEffect } from "react";
import { clubHref, mauveSlug } from "@/lib/club-path";

/** Forwards a link from before clubs had addresses, keeping its match or player. */
export default function OldLink() {
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    // A full load, because a router change this early duplicates the page's
    // title and app manifest tags.
    window.location.replace(clubHref(pathname, mauveSlug) + search + hash);
  }, []);
  return (
    <p className="section page-section" role="status">
      Opening Mauve FC…
    </p>
  );
}
