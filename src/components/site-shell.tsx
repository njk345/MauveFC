"use client";
import Link from "@/components/club-link";
import { usePathname } from "next/navigation";
import { clubPagePath } from "@/lib/club-path";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  FlaskConical,
  Menu,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Modal } from "./modal";
import { Crest, SundayMark } from "./brand";
import { mauveClub, useClub } from "./club-provider";
import { usePrototype } from "./prototype-provider";
import { useAuth } from "./auth/auth-provider";
import { OwnerInvitation } from "./owner-invitation";
import { PlayerInvitationBanner } from "./player-invitation";
import { useInstall } from "./install-provider";
import { seasonSelectorLabel } from "@/features/seasons/details";
const nav = [
  ["Home", "/"],
  ["Schedule", "/schedule/"],
  ["Results", "/results/"],
  ["Players", "/players/"],
  ["Stats", "/stats/"],
  ["Team", "/team/"],
];
export function SiteShell({ children }: { children: ReactNode }) {
  return useClub() ? (
    <ClubShell>{children}</ClubShell>
  ) : (
    <SharedShell>{children}</SharedShell>
  );
}
function Notice() {
  const { notice } = usePrototype();
  return notice ? (
    <div className="toast" role="status">
      <Check size={18} />
      {notice}
    </div>
  ) : null;
}
function Invitations() {
  const auth = useAuth();
  // New players choose a password first.
  if (auth.passwordSetup) return null;
  return auth.invitations.map((invitation) => (
    <PlayerInvitationBanner key={invitation.generation} invitation={invitation} />
  ));
}
/** The front page, sign-in and club setup belong to Sunday Club itself. */
function SharedShell({ children }: { children: ReactNode }) {
  const auth = useAuth(),
    { setNotice } = usePrototype(),
    // Sign-in has its own account buttons.
    signOut = auth.user && !usePathname().startsWith("/login");
  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <a href="/?clubs" className="wordmark sunday-wordmark">
            <SundayMark />
            <span>SUNDAY CLUB</span>
          </a>
          {signOut && (
            <nav className="account-links" aria-label="Your account">
              <a className="text-link" href="/?clubs">Clubs</a>
              <a className="text-link" href="/me/">My Career</a>
              <button
                className="text-link"
                onClick={() => void auth.signOut().catch((e) => setNotice(e.message))}
              >
                Sign out
              </button>
            </nav>
          )}
        </div>
      </header>
      <main id="main-content">
        <Invitations />
        {children}
      </main>
      <Notice />
    </>
  );
}
/** Appears once there is more than one club to be in. */
function ClubSwitcher() {
  const auth = useAuth(),
    club = useClub() ?? mauveClub,
    { seasonId } = usePrototype();
  if (!auth.user || (auth.clubs.length < 2 && !auth.canStartClub)) return null;
  const joined = auth.clubs.some((c) => c.id === club.id);
  return (
    <div className="club-switcher">
      <label>
        <span className="sr-only">Club</span>
        <select
          aria-label="Club"
          value={club.id}
          onChange={(e) => {
            const next = auth.clubs.find((c) => c.id === e.target.value);
            // A full load, so nothing from this club is left on screen.
            window.location.assign(next ? `/${next.slug}/` : "/?clubs");
          }}
        >
          {!joined && <option value={club.id}>{club.name}</option>}
          {auth.clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="">All clubs…</option>
        </select>
        <ChevronDown size={13} aria-hidden="true" />
      </label>
      <span>
        {auth.owner
          ? "Owner"
          : auth.captainOf(seasonId)
            ? "Captain this season"
            : auth.member
              ? "Member"
              : "Visitor"}
        <a href="/me/">My Career</a>
      </span>
    </div>
  );
}
function ClubShell({ children }: { children: ReactNode }) {
  const club = useClub() ?? mauveClub,
    isMauve = club.id === mauveClub.id;
  const auth = useAuth();
  // Installing adds Mauve FC's own app, so other clubs don't offer it.
  const installed = useInstall().installed || !isMauve;
  const address = usePathname(),
    pathname = clubPagePath(address),
    {
      seasonId,
      setSeasonId,
      reset,
      seasons,
      league,
      live,
      ready,
      loadError,
      refresh,
    } = usePrototype();
  const [menu, setMenu] = useState(false),
    [confirm, setConfirm] = useState(false);
  const selectedSeason = seasons.find((season) => season.id === seasonId);
  const teamOnly = auth.member && !auth.captainOf(seasonId);
  const permitsEmptySeason =
    pathname.replace(/\/$/, "") === "/captain/season" ||
    pathname.startsWith("/players");
  const leagueWebsite =
    selectedSeason?.leagueWebsite ||
    league?.standingsUrl ||
    (isMauve && !selectedSeason?.source ? "https://www.nycsoccer.com/" : "");
  return (
    <>
      {!live && (
        <div className="sample-strip">
          <span><FlaskConical size={13} /> Interactive prototype · fictional sample data</span>
          <button onClick={() => setConfirm(true)}>
            <RotateCcw size={12} /> Reset demo
          </button>
        </div>
      )}
      <header className="site-header">
        <ClubSwitcher />
        <div className="header-inner">
          <Link href="/" className="wordmark" onClick={() => setMenu(false)}>
            <Crest small />
            <span>
              {isMauve ? (
                <>
                  MAUVE<span className="wordmark-fc"> FC</span>
                  <small>BROOKLYN, NEW YORK</small>
                </>
              ) : (
                <>
                  <span className="wordmark-name">{club.name}</span>
                  <small>ON SUNDAY CLUB</small>
                </>
              )}
            </span>
          </Link>
          <nav className="desktop-nav" aria-label="Main navigation">
            {nav.map(([label, href]) => (
              <Link
                key={href}
                href={href}
                className={
                  pathname === href || pathname === href.slice(0, -1)
                    ? "active"
                    : ""
                }
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="header-actions">
            <label className="season-select">
              <span className="sr-only">Season</span>
              <select
                aria-label="Season"
                title={
                  selectedSeason
                    ? seasonSelectorLabel(selectedSeason)
                    : "No seasons"
                }
                value={seasonId}
                disabled={!seasons.length}
                onChange={(e) => setSeasonId(e.target.value)}
              >
                {!seasons.length && <option value="">No seasons</option>}
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {seasonSelectorLabel(s)}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>
            <Link
              href={teamOnly ? "/team/" : "/captain/"}
              className={`captain-link ${pathname.includes("captain") ? "active" : ""}`}
            >
              <ShieldCheck size={15} />
              <span>
                {teamOnly ? "Team area" : "Captain’s area"}
              </span>
              <ArrowUpRight size={14} />
            </Link>
            <button
              className="menu-button icon-button"
              aria-label={menu ? "Close navigation" : "Open navigation"}
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
        {menu && (
          <nav className="mobile-nav" aria-label="Mobile navigation">
            {nav.map(([label, href]) => (
              <Link onClick={() => setMenu(false)} key={href} href={href}>
                {label}
                <ArrowUpRight size={17} />
              </Link>
            ))}
            {auth.user && (
              <a href="/me/">
                My Career <ArrowUpRight size={17} />
              </a>
            )}
            {!teamOnly && (
              <Link onClick={() => setMenu(false)} href="/captain/">
                Captain’s area <ShieldCheck size={17} />
              </Link>
            )}
            {!installed && (
              <Link onClick={() => setMenu(false)} href="/install/">
                Add to home screen <Download size={17} />
              </Link>
            )}
          </nav>
        )}
      </header>
      <main id="main-content">
        {auth.ownerInvite && <OwnerInvitation />}
        <Invitations />
        {live &&
        // Sign-in and forwarded old links don't need the club to load first.
        pathname !== address &&
        pathname !== "/install/" &&
        pathname !== "/install" &&
        (!ready || loadError || (!seasons.length && !permitsEmptySeason)) ? (
          <div className="section page-section">
            <div className="access-panel" role="status">
              <h1>
                {!ready
                  ? "Loading the club…"
                  : loadError
                    ? "We couldn’t load the club."
                    : "No seasons yet"}
              </h1>
              <p>
                {loadError ||
                  (!ready
                    ? "One moment, please."
                    : "Your captain is still setting up the first season.")}
              </p>
              {loadError && (
                <button
                  className="button"
                  onClick={() => void refresh().catch(() => {})}
                >
                  Try again
                </button>
              )}
              {ready && !loadError && !seasons.length && auth.owner && (
                <Link className="button" href="/captain/season/">
                  Add a season
                </Link>
              )}
              {ready && !loadError && !seasons.length && auth.member && (
                <Link className="button secondary" href="/players/">
                  View player directory
                </Link>
              )}
            </div>
          </div>
        ) : (
          children
        )}
      </main>
      <footer>
        <div className="footer-main">
          <Link href="/" className="footer-brand">
            <Crest small />
            <span>{club.name}</span>
          </Link>
          <div className="footer-links">
            {leagueWebsite && (
              <a href={leagueWebsite} target="_blank" rel="noreferrer">
                Our league <ArrowUpRight size={14} />
              </a>
            )}
            {auth.user && (
              <a href="/me/">
                My Career <ArrowUpRight size={14} />
              </a>
            )}
            {!teamOnly && (
              <Link href="/captain/">
                Captain’s area <ArrowUpRight size={14} />
              </Link>
            )}
            {!installed && (
              <Link href="/install/">
                Add to home screen <Download size={14} />
              </Link>
            )}
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 {club.name}{!live && " · Sample-data prototype"}</span>
          <span>
            {isMauve && "Brooklyn, NY · "}
            <a href="/?clubs">Sunday Club</a>
          </span>
        </div>
      </footer>
      <Notice />
      {confirm && (
        <Modal onClose={() => setConfirm(false)}>
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              autoFocus
              className="dialog-close icon-button"
              aria-label="Close reset dialog"
              onClick={() => setConfirm(false)}
            >
              <X />
            </button>
            <RotateCcw size={28} />
            <h2 id="reset-title">A fresh kickoff?</h2>
            <p>
              This clears your saved sample edits and restores the original demo
              season.
            </p>
            <div className="button-row">
              <button
                className="button secondary"
                onClick={() => setConfirm(false)}
              >
                Keep my edits
              </button>
              <button
                className="button"
                onClick={() => {
                  reset();
                  setConfirm(false);
                }}
              >
                Reset demo
              </button>
            </div>
          </section>
        </Modal>
      )}
    </>
  );
}
