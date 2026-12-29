/** Mauve FC's address, and for now the only club. */
export const mauveSlug = "mauve-fc";

/** Puts a page path inside the club. Sign-in is shared by every club. */
export function clubHref(href: string) {
  if (!/^\/(?!\/)/.test(href) || /^\/login(?:[/?#]|$)/.test(href)) return href;
  return `/${mauveSlug}${href}`;
}

/** Page path without the club, so "/mauve-fc/team/" becomes "/team/". */
export function clubPagePath(pathname: string) {
  const [, first, ...rest] = pathname.split("/");
  return first === mauveSlug ? `/${rest.join("/")}` : pathname;
}
