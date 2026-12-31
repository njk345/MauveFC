"use client";
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  clubPagePath,
  clubSlugIn,
  isBuiltPage,
  mauveSlug,
  setCurrentClub,
} from "@/lib/club-path";
import { configured, mauveClubId, setClubId } from "@/lib/supabase/config";
import { findClub } from "@/lib/supabase/repository";
import { savedMauveColor, saveMauveColor } from "@/lib/mauve-color";
import type { Club } from "@/lib/types";
import { SundayMark } from "./brand";

export const mauveClub: Club = {
  id: mauveClubId,
  name: "Mauve FC",
  slug: mauveSlug,
  color: "mauve",
  published: true,
};
/** The open club, or null on shared pages: the front page, sign-in and setup. */
const Context = createContext<Club | null>(mauveClub);
export const useClub = () => useContext(Context);

type Lookup = { slug: string; club?: Club | null; failed?: boolean };
const useBrowserLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

export function ClubProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname(),
    slug = clubSlugIn(pathname);
  // The 404 page's HTML can't know its address, so wait for the browser.
  const [mounted, setMounted] = useState(false),
    [lookup, setLookup] = useState<Lookup | null>(null),
    [attempt, setAttempt] = useState(0);
  useEffect(() => setMounted(true), []);
  const other = slug && slug !== mauveSlug ? slug : null;
  useEffect(() => {
    if (!other) return;
    if (!configured) return setLookup({ slug: other, club: null });
    let active = true;
    setLookup(null);
    void findClub(other).then(
      (club) => {
        if (!active) return;
        if (club && club.slug !== other)
          // The club changed its address since this link was shared.
          window.location.replace(
            `/${club.slug}${clubPagePath(window.location.pathname)}${window.location.search}${window.location.hash}`,
          );
        else setLookup({ slug: other, club });
      },
      () => active && setLookup({ slug: other, failed: true }),
    );
    return () => {
      active = false;
    };
  }, [other, attempt]);
  // Mauve FC's pages are built ahead, so only its color is looked up. This
  // browser remembers it, so the next page opens in the right color.
  const [mauveColor, setMauveColor] = useState(mauveClub.color),
    onMauve = slug === mauveSlug;
  useBrowserLayoutEffect(() => setMauveColor(savedMauveColor()), []);
  useEffect(() => {
    if (!onMauve || !configured) return;
    let active = true;
    void findClub(mauveSlug).then(
      (found) => {
        if (!active || !found?.color) return;
        saveMauveColor(found.color);
        setMauveColor(found.color);
      },
      () => {
        /* Keep the color we have. */
      },
    );
    return () => {
      active = false;
    };
  }, [onMauve]);
  const mauve = useMemo(() => ({ ...mauveClub, color: mauveColor }), [mauveColor]);
  const found = lookup?.slug === other ? lookup : null;
  const club = other ? found?.club ?? null : slug ? mauve : null;
  if (typeof window !== "undefined") {
    // Requests and links outside React read these, so set them before the
    // pages below render. A server render always describes Mauve FC.
    setClubId(club?.id ?? "");
    setCurrentClub(club ?? mauveClub);
  }
  const color = club?.color ?? "mauve";
  useBrowserLayoutEffect(() => {
    document.documentElement.dataset.club = color;
  }, [color]);

  if ((!mounted && !isBuiltPage(pathname)) || (other && !club))
    return (
      <ClubStatus
        slug={found ? other : null}
        failed={found?.failed}
        retry={() => setAttempt((n) => n + 1)}
      />
    );
  return (
    <Context.Provider value={club}>
      {/* Nothing loaded for one club survives into another. */}
      <Fragment key={club?.id ?? "shared"}>{children}</Fragment>
    </Context.Provider>
  );
}

function ClubStatus({
  slug,
  failed,
  retry,
}: {
  slug: string | null;
  failed?: boolean;
  retry: () => void;
}) {
  return (
    <main id="main-content" className="section page-section">
      <div className="access-panel" role="status">
        <SundayMark />
        {!slug ? (
          <h1>Loading the club…</h1>
        ) : failed ? (
          <>
            <h1>We couldn’t load the club.</h1>
            <button className="button" onClick={retry}>
              Try again
            </button>
          </>
        ) : (
          <>
            <h1>We can’t show this club.</h1>
            <p>
              The link may be wrong, or the club may be private. If it’s your
              club, sign in to open it.
            </p>
            <a className="button" href={`/login/?club=${slug}`}>
              Sign in
            </a>
            <a className="text-link" href="/?clubs">
              Go to Sunday Club
            </a>
          </>
        )}
      </div>
    </main>
  );
}
