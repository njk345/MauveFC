"use client";
import Link from "@/components/club-link";
import { usePathname } from "next/navigation";
import { clubPagePath } from "@/lib/club-path";
import { useState, type ReactNode } from "react";
import { ChevronDown, KeyRound, ShieldCheck, LogOut } from "lucide-react";
import { useAuth } from "./auth-provider";
import { usePrototype } from "../prototype-provider";
import { LeagueConnectionPanel } from "../league-connection";
const tools = [
  ["Results", "/captain/"],
  ["Player stats", "/captain/stats/"],
  ["Fixtures", "/captain/fixtures/"],
  ["Season", "/captain/season/"],
  ["Roster", "/captain/roster/"],
  ["Player accounts", "/captain/access/"],
  ["Club", "/captain/club/"],
  ["Matchday hub", "/team/"],
] as const;
export function CaptainAccess({ children }: { children: ReactNode }) {
  const auth = useAuth(),
    { setNotice, seasonId, setSeasonId, seasons, ready } = usePrototype(),
    [menu, setMenu] = useState(false),
    path = clubPagePath(usePathname()).replace(/\/?$/, "/"),
    current = tools.find(([, href]) => href === path)?.[0];
  if (auth.live) {
    if (!auth.configured)
      return (
        <div className="section page-section">
          <div className="access-panel">
            <ShieldCheck />
            <h1>Captain sign-in</h1>
            <p>Team sign-in is being connected. Please check back shortly.</p>
            <Link className="button secondary" href="/">
              Back to the club
            </Link>
          </div>
        </div>
      );
    if (auth.loading)
      return (
        <div className="section page-section" role="status">
          Checking captain access…
        </div>
      );
    if (!auth.user)
      return (
        <div className="section page-section">
          <div className="access-panel">
            <ShieldCheck />
            <h1>Captain area</h1>
            <p className="page-slogan">The captain’s corner.</p>
            <p>
              Sign in with your invited email to manage the squad and publish
              results.
            </p>
            <Link href="/login/" className="button">
              Captain sign-in
            </Link>
          </div>
        </div>
      );
    if (!auth.anyCaptain)
      return (
        <div className="section page-section">
          <div className="access-panel">
            <ShieldCheck />
            <h1>You’re signed in.</h1>
            <p>
              Your account doesn’t have captain access. The club’s owner chooses
              the captains for each season.
            </p>
            <button
              className="button secondary"
              onClick={() =>
                void auth.signOut().catch((e) => setNotice(e.message))
              }
            >
              Sign out
            </button>
          </div>
        </div>
      );
    // A captain's tools follow the selected season.
    if (ready && !auth.captainOf(seasonId)) {
      const selected = seasons.find((s) => s.id === seasonId);
      return (
        <div className="section page-section">
          <div className="access-panel">
            <ShieldCheck />
            <h1>You don’t captain this season.</h1>
            <p>
              {selected ? `You can’t edit ${selected.name}. ` : ""}Open a season
              you captain:
            </p>
            {seasons
              .filter((s) => auth.captainOf(s.id))
              .map((s) => (
                <button
                  key={s.id}
                  className="button secondary"
                  onClick={() => setSeasonId(s.id)}
                >
                  {s.name}
                </button>
              ))}
            <Link className="text-link" href="/team/">
              Back to Team
            </Link>
          </div>
        </div>
      );
    }
  }
  return (
    <>
      <div
        className={`section captain-navigation${menu ? " open" : ""}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") setMenu(false);
        }}
      >
        <button
          type="button"
          className="captain-menu-button"
          aria-expanded={menu}
          aria-controls="captain-menu"
          onClick={() => setMenu(!menu)}
        >
          <span>
            Captain menu{current && <strong>{current}</strong>}
          </span>
          <ChevronDown size={18} aria-hidden="true" />
        </button>
        <div className="captain-menu" id="captain-menu">
          <nav aria-label="Captain tools">
            {tools.filter(([label]) => label !== "Club" || (auth.live && auth.owner)).map(([label, href]) => (
              <Link
                key={href}
                href={href}
                aria-current={href === path ? "page" : undefined}
                onClick={() => setMenu(false)}
              >
                {label}
              </Link>
            ))}
          </nav>
          {auth.live ? (
            <div className="captain-account">
              <Link className="text-link" href="/login/?account=password">
                <KeyRound size={14} />
                Password
              </Link>
              <button
                className="text-link"
                onClick={() =>
                  void auth.signOut().catch((e) => setNotice(e.message))
                }
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          ) : (
            <Link className="text-link" href="/login/">
              <ShieldCheck size={14} />
              Captain sign-in
            </Link>
          )}
        </div>
      </div>
      {auth.live && <LeagueConnectionPanel />}
      {children}
    </>
  );
}
