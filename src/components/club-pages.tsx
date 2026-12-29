"use client";
import dynamic from "next/dynamic";
import { Suspense, useEffect, type ComponentType, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { clubPagePath } from "@/lib/club-path";
import Link from "./club-link";
import { useClub } from "./club-provider";
import { CaptainAccess } from "./auth/captain-access";

const loading = () => (
  <p className="section page-section" role="status">
    Loading…
  </p>
);
const page = (load: () => Promise<ComponentType>) => dynamic(load, { loading });
const captain = (Page: ComponentType) =>
  function CaptainOnly() {
    return (
      <CaptainAccess>
        <Page />
      </CaptainAccess>
    );
  };
const PlayerProfile = dynamic(
  () => import("./season-pages").then((m) => m.PlayerProfile),
  { loading },
);
function LinkedProfile() {
  const id = useSearchParams().get("id") || "";
  return <PlayerProfile key={id} id={id} />;
}

/** The pages in src/app/[club], for clubs whose pages aren't built ahead. */
const pages: Record<string, [title: string, Page: ComponentType]> = {
  "/": ["", page(() => import("./home-page").then((m) => m.HomePage))],
  "/schedule": ["Schedule", page(() => import("./season-pages").then((m) => m.SchedulePage))],
  "/results": ["Results", page(() => import("./season-pages").then((m) => m.ResultsPage))],
  "/players": ["The squad", page(() => import("./season-pages").then((m) => m.PlayersPage))],
  "/players/me": ["My profile", page(() => import("./my-profile").then((m) => m.MyProfilePage))],
  "/players/profile": ["Player", LinkedProfile],
  "/stats": ["Season stats", page(() => import("./stats-page").then((m) => m.StatsPage))],
  "/team": ["Matchday hub", page(() => import("./team-page").then((m) => m.TeamPage))],
  "/captain": ["Captain’s area", captain(page(() => import("./captain-page").then((m) => m.CaptainPage)))],
  "/captain/stats": ["Player stats", captain(page(() => import("./captain-player-stats").then((m) => m.CaptainPlayerStats)))],
  "/captain/fixtures": ["Manage fixtures", captain(page(() => import("./captain-management").then((m) => m.FixtureManagement)))],
  "/captain/season": ["Season settings", captain(page(() => import("./captain-season").then((m) => m.CaptainSeason)))],
  "/captain/roster": ["Manage roster", captain(page(() => import("./captain-management").then((m) => m.RosterManagement)))],
  "/captain/access": ["Player accounts", captain(page(() => import("./player-accounts").then((m) => m.PlayerAccounts)))],
  "/captain/club": ["Club settings", captain(page(() => import("./club-settings").then((m) => m.ClubSettings)))],
};

export function ClubPages() {
  const club = useClub(),
    path = clubPagePath(usePathname()).replace(/(.)\/$/, "$1"),
    // Shared pages have files of their own, so only a club's can be found here.
    [title, Page] = (club && pages[path]) || ["Page not found", null];
  useEffect(() => {
    const site = club?.name ?? "Sunday Club";
    document.title = title ? `${title} · ${site}` : site;
  }, [title, club]);
  let content: ReactNode;
  if (Page) content = <Page key={path} />;
  else
    content = (
      <div className="section page-section">
        <div className="access-panel">
          <h1>Page not found.</h1>
          <p>The link may be old or mistyped.</p>
          {club ? (
            <Link className="button" href="/">
              Go to {club.name}
            </Link>
          ) : (
            <a className="button" href="/">
              Go to Sunday Club
            </a>
          )}
        </div>
      </div>
    );
  return <Suspense fallback={loading()}>{content}</Suspense>;
}
