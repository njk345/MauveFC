/** Mauve FC's address. Its pages are built ahead; other clubs load on request. */
export const mauveSlug = "mauve-fc";

/**
 * First parts of an address that no club can use. The database refuses the
 * same list in `private.claim_club_slug`.
 */
export const reservedSlugs = [
  "about", "account", "admin", "api", "app", "assets", "billing", "blog",
  "calendar", "captain", "club", "clubs", "contact", "fonts", "help", "home",
  "icons", "images", "index", "install", "invite", "join", "legal", "login",
  "logout", "manifest", "me", "new", "next", "not-found", "password",
  "players", "pricing", "privacy", "profile", "public", "results", "schedule",
  "search", "settings", "signin", "sign-in", "signup", "sign-up", "start",
  "static", "stats", "status", "sunday-club", "sundayclub", "support", "team",
  "teams", "terms", "www",
];

/** The club in an address, or null on shared pages such as sign-in. */
export function clubSlugIn(pathname: string) {
  const first = pathname.split("/")[1]?.toLowerCase() ?? "";
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(first) && !reservedSlugs.includes(first)
    ? first
    : null;
}

let current = { name: "Mauve FC", slug: mauveSlug };
/** Links and fallback names follow the open club, set by ClubProvider. */
export function setCurrentClub(club: { name: string; slug: string }) {
  current = club;
}
export function clubName() {
  return current.name;
}

/** Puts a page path inside the club. Sign-in is shared by every club. */
export function clubHref(href: string, slug = current.slug) {
  if (!/^\/(?!\/)/.test(href)) return href;
  if (/^\/login(?:[/?#]|$)/.test(href))
    return slug === mauveSlug
      ? href
      : `${href}${href.includes("?") ? "&" : "?"}club=${slug}`;
  return `/${slug}${href}`;
}

/** Page path without the club, so "/mauve-fc/team/" becomes "/team/". */
export function clubPagePath(pathname: string) {
  if (!clubSlugIn(pathname)) return pathname;
  return `/${pathname.split("/").slice(2).join("/")}`;
}

/** Suggests an address from a club's name. */
export function clubSlugFrom(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
}

const clubPages = [
  "", "captain", "captain/access", "captain/club", "captain/fixtures",
  "captain/roster", "captain/season", "captain/stats", "install", "players",
  "players/me", "players/profile", "results", "schedule", "stats", "team",
];
/**
 * True when this address has a page of its own. Every other address opens the
 * site's 404 page, which finds the club while the visitor waits.
 */
export function isBuiltPage(pathname: string) {
  const slug = clubSlugIn(pathname);
  const page = clubPagePath(pathname).replace(/^\/|\/$/g, "");
  if (slug) return slug === mauveSlug && clubPages.includes(page);
  return page === "login" || page === "new" || page === "me" ||
    (clubPages.includes(page) && page !== "captain/club");
}
