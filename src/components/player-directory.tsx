"use client";
import Link from "@/components/club-link";
import { publishedMatches } from "@/features/stats/queries";
import { playerHref } from "@/lib/player-link";
import { positionGroupLabel } from "@/lib/player-positions";
import { PositionGroupFields } from "./position-group-fields";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, LockKeyhole, Search } from "lucide-react";
import { useAuth } from "./auth/auth-provider";
import { usePrototype } from "./prototype-provider";
import {
  readPlayerDirectory,
  writePlayerDetails,
} from "@/lib/supabase/repository";
import {
  preferredPositions,
  type DirectoryPlayer,
  type Match,
  type Player,
} from "@/lib/types";
import {
  PlayerDetailFields,
  withEditableDetails,
} from "./player-detail-fields";

function DirectoryDetailsEditor({
  player,
  onSave,
  onClose,
  onReload,
}: {
  player: DirectoryPlayer;
  onSave: (player: DirectoryPlayer) => void;
  onClose: () => void;
  onReload: () => void;
}) {
  const [editing, setEditing] = useState<Player>(() =>
    withEditableDetails(player),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const details = await writePlayerDetails(editing);
      onSave({ ...player, ...details });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save player details.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="management-form directory-details-editor" onSubmit={save}>
      <h2>Edit {player.name}</h2>
      <p className="help-text">
        Update this player’s club record across every season and guest
        appearance.
      </p>
      <PositionGroupFields player={editing} onChange={setEditing} />
      <PlayerDetailFields player={editing} onChange={setEditing} />
      {error && (
        <div className="form-errors" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="button secondary small"
            onClick={onReload}
          >
            Reload directory
          </button>
        </div>
      )}
      <div className="button-row">
        <button className="button" disabled={busy}>
          {busy ? "Saving…" : "Save player details"}
        </button>
        <button
          className="button secondary"
          type="button"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export function PlayerDirectory({ matches }: { matches: Match[] }) {
  const auth = useAuth(),
    { seasons, seasonId, refresh, setNotice } = usePrototype();
  const [response, setResponse] = useState<{
    owner: string;
    players?: DirectoryPlayer[];
    error?: string;
  }>();
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [position, setPosition] = useState("all"),
    [editingId, setEditingId] = useState(""),
    [reload, setReload] = useState(0);
  const owner = `${auth.user?.id}:${auth.member}:${auth.roleKey}:${auth.loading}:${reload}`;
  const latestAppearances = useMemo(() => {
    const appearances = new Map<string, Match>();
    for (const match of publishedMatches(matches, "newest-first")) {
      if (!match.kickoff || !Number.isFinite(Date.parse(match.kickoff))) continue;
      for (const stat of match.result?.stats || []) {
        if (stat.appeared && !appearances.has(stat.playerId))
          appearances.set(stat.playerId, match);
      }
    }
    return appearances;
  }, [matches]);
  useEffect(() => {
    setResponse(undefined);
    setEditingId("");
    if (!auth.member || auth.loading) return;
    let active = true;
    void readPlayerDirectory().then(
      (data) => {
        if (active) setResponse({ owner, players: data });
      },
      (e) => {
        if (active) {
          setResponse({ owner, error: e.message });
          void auth.refreshAccess().catch(() => {});
        }
      },
    );
    return () => {
      active = false;
    };
  }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!auth.member || auth.loading) return null;
  const current = response?.owner === owner ? response : undefined;
  const players = current?.players,
    error = current?.error;
  const editing = players?.find((p) => p.id === editingId);
  const search = query.trim().toLocaleLowerCase();
  const filtered = (players || []).filter(
    (p) =>
      (p.name.toLocaleLowerCase().includes(search) ||
        (auth.anyCaptain &&
          [
            p.captainDetails?.email,
            p.captainDetails?.phone,
            p.captainDetails?.relationshipNote,
          ].some((v) =>
            v?.toLocaleLowerCase().includes(search),
          ))) &&
      (position === "all" ||
        (position === "unknown"
          ? !p.preferredPositions?.length
          : p.preferredPositions?.some((p) => p === position))) &&
      (filter === "all" ||
        (filter === "roster" && p.rosterSeasonIds.includes(seasonId)) ||
        (filter === "guests" && p.guestGames > 0) ||
        (filter === "past" &&
          p.rosterSeasonIds.length > 0 &&
          !p.rosterSeasonIds.includes(seasonId))),
  );
  return (
    <section className="player-directory" aria-label="Club player directory">
      <div className="directory-heading">
        <h2>Club player directory</h2>
        <span className="directory-private">
          <LockKeyhole size={16} />
          Team members only
        </span>
      </div>
      <div className="directory-controls">
        <label className="form-field">
          <span>Search</span>
          <div className="guest-search-input">
            <Search size={17} />
            <input
              aria-label="Search club directory"
              value={query}
              maxLength={100}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                auth.anyCaptain
                  ? "Name, contact details or notes"
                  : "Player name"
              }
            />
          </div>
        </label>
        <label className="form-field">
          <span>Preferred position</span>
          <select
            aria-label="Filter preferred position"
            value={position}
            onChange={(e) => setPosition(e.target.value)}
          >
            <option value="all">All positions</option>
            {preferredPositions.map((p) => (
              <option key={p}>{p}</option>
            ))}
            <option value="unknown">Preferences not recorded</option>
          </select>
        </label>
        <label className="form-field">
          <span>Roster history</span>
          <select
            aria-label="Filter player directory"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All players</option>
            <option value="roster">This season’s roster</option>
            <option value="guests">Guest assignments</option>
            <option value="past">Past roster players</option>
          </select>
        </label>
      </div>
      {!players && !error && <p role="status">Loading player history…</p>}
      {error && (
        <div role="alert" className="form-errors">
          <p>{error}</p>
          <button
            type="button"
            className="button secondary"
            onClick={() => setReload((v) => v + 1)}
          >
            Retry directory
          </button>
        </div>
      )}
      {players && (
        <>
          {auth.anyCaptain && editing && (
            <DirectoryDetailsEditor
              key={`${owner}:${editing.id}:${editing.captainDetails?.revision ?? 0}`}
              player={editing}
              onClose={() => setEditingId("")}
              onReload={() => setReload((v) => v + 1)}
              onSave={(updated) => {
                setResponse({
                  owner,
                  players: players.map((p) =>
                    p.id === updated.id ? updated : p,
                  ),
                });
                setEditingId("");
                setNotice("Player details saved to the club directory.");
                void refresh().catch(() => {});
              }}
            />
          )}
          <p className="directory-count" aria-live="polite">
            {filtered.length}{filtered.length !== players.length && ` of ${players.length}`}{" "}
            {players.length === 1 ? "player" : "players"}
          </p>
          <div className="directory-grid">
            {filtered.map((p) => {
              const currentRoster = p.rosterSeasonIds.includes(seasonId);
              const rosterStatus = currentRoster
                ? "Current roster"
                : p.rosterSeasonIds.length
                  ? "Past roster"
                  : p.guestGames > 0 ? "Guest" : "";
              const rosterSeasons = seasons.filter((season) => p.rosterSeasonIds.includes(season.id));
              const latest = latestAppearances.get(p.id);
              const lastPlayed = latest?.kickoff
                ? new Intl.DateTimeFormat("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    timeZone: seasons.find((season) => season.id === latest.seasonId)?.timeZone ?? "America/New_York",
                  }).format(new Date(latest.kickoff))
                : undefined;
              const details = auth.anyCaptain ? p.captainDetails : undefined;
              return (
                <article key={p.id} className="directory-player-card">
                  <div className="directory-player-heading">
                    <span className="directory-number" aria-label={`Jersey number ${p.number}`}>{p.number}</span>
                    <div>
                      <h3><Link href={playerHref(p.id)}>{p.name}</Link></h3>
                      <p>{positionGroupLabel(p)}</p>
                    </div>
                    {rosterStatus && (
                      <span className={`directory-roster-status${currentRoster ? " current" : ""}`}>
                        {rosterStatus}
                      </span>
                    )}
                  </div>
                  <dl className="directory-history">
                    {!!p.preferredPositions?.length && (
                      <div>
                        <dt>Prefers</dt>
                        <dd>{p.preferredPositions.join(" · ")}</dd>
                      </div>
                    )}
                    {rosterSeasons.length > 0 && (
                      <div>
                        <dt>Seasons</dt>
                        <dd>{rosterSeasons.map((season) => season.name).join(" · ")}</dd>
                      </div>
                    )}
                    {lastPlayed && (
                      <div>
                        <dt>Last played</dt>
                        <dd>{lastPlayed}</dd>
                      </div>
                    )}
                    {(p.appearances > 0 || p.guestGames > 0) && (
                      <div>
                        <dt>Games</dt>
                        <dd>
                          {p.appearances > 0 && `${p.appearances} recorded ${p.appearances === 1 ? "appearance" : "appearances"}`}
                          {p.appearances > 0 && p.guestGames > 0 && " · "}
                          {p.guestGames > 0 && `${p.guestGames} guest game ${p.guestGames === 1 ? "assignment" : "assignments"}`}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {auth.anyCaptain && (
                    <div className="directory-captain-details">
                      <div className="directory-contact-actions">
                        {(details?.email || details?.phone || details?.relationshipNote) && (
                          <details className="directory-contact">
                            <summary>Contact & notes <ChevronDown size={14} aria-hidden="true" /></summary>
                            <div className="directory-contact-content">
                              {details.email && <a href={`mailto:${encodeURIComponent(details.email)}`}>{details.email}</a>}
                              {details.phone && <a href={`tel:${details.phone.replace(/[^+\d]/g, "")}`}>{details.phone}</a>}
                              {details.relationshipNote && <p className="directory-relationship-note">{details.relationshipNote}</p>}
                            </div>
                          </details>
                        )}
                        {p.canEdit !== false && <button
                          type="button"
                          className="text-link directory-edit"
                          onClick={() => {
                            setEditingId(p.id);
                            requestAnimationFrame(() =>
                              document.querySelector(".directory-details-editor")
                                ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                            );
                          }}
                        >
                          Edit player details
                        </button>}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          {!filtered.length && (
            <p className="empty-state">No players match this search.</p>
          )}
        </>
      )}
    </section>
  );
}
