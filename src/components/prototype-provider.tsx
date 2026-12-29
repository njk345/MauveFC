"use client";
import {
  createContext,
  useRef,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  initialMatches,
  players as samplePlayers,
  seasons as sampleSeasons,
} from "@/lib/sample-data";
import type {
  LeagueConnection,
  Match,
  RemovedFixture,
  Player,
  PrototypeData,
  Result,
  Season,
  SeasonDetails,
  SeasonPlayerRecord,
  GuestChange,
} from "@/lib/types";
import { validateDraft, validateResult } from "@/features/matches/validation";
import { publishBlockedUntilKickoff } from "@/features/matches/kickoff";
import { useAuth } from "./auth/auth-provider";
import { useClub } from "./club-provider";
import { mauveClubId, clubId } from "@/lib/supabase/config";
import {
  readPublicClub,
  readCaptainClub,
  readDrafts,
  writeResult,
  writeFixture,
  writeFixtureRemoval,
  writeSeasonComplete,
  writePlayer,
  type ClubSnapshot,
  writeMatchGuest,
  writeSeasonDetails,
  deleteClubSeason,
  readSeasonPlayerRecord,
  deleteSeasonPlayer,
  type GuestInput,
} from "@/lib/supabase/repository";
import {
  seasonPlayerRecord,
  withoutSeasonPlayer,
} from "@/features/seasons/remove-player";
import { applyGuestToMatch, matchPlayers } from "@/lib/match-players";
const KEY = "mauve-fc-prototype-v1";
/** Each club remembers its own season. */
const seasonKey = () =>
  clubId && clubId !== mauveClubId
    ? `sunday-club-season:${clubId}`
    : "mauve-fc-selected-season";
const initial: PrototypeData = {
  seasons: sampleSeasons,
  version: 1,
  matches: initialMatches,
  players: samplePlayers,
  roster: sampleSeasons.flatMap((s) =>
    samplePlayers.map((p) => ({ seasonId: s.id, playerId: p.id })),
  ),
  history: [],
};
type Context = {
  league?: LeagueConnection;
  ready: boolean;
  resetVersion: number;
  matches: Match[];
  removedFixtures: RemovedFixture[];
  players: Player[];
  seasons: Season[];
  roster: { seasonId: string; playerId: string }[];
  seasonId: string;
  setSeasonId: (id: string) => void;
  drafts: Record<string, Result>;
  saveResult: (id: string, result: Result) => Promise<void>;
  saveFixture: (match: Match) => Promise<void>;
  removeFixture: (match: Match) => Promise<void>;
  restoreFixture: (match: RemovedFixture) => Promise<void>;
  setSeasonComplete: (
    id: string,
    revision: number,
    completed: boolean,
  ) => Promise<void>;
  savePlayer: (player: Player) => Promise<void>;
  previewSeasonPlayerRemoval: (
    seasonId: string,
    playerId: string,
  ) => Promise<SeasonPlayerRecord>;
  removeSeasonPlayer: (
    seasonId: string,
    playerId: string,
    expected: SeasonPlayerRecord,
  ) => Promise<void>;
  saveSeasonDetails: (season: Season, details: SeasonDetails) => Promise<void>;
  deleteSeason: (season: Season, confirmation: string) => Promise<void>;
  changeGuest: (
    matchId: string,
    revision: number,
    input: GuestInput,
  ) => Promise<GuestChange>;
  refresh: () => Promise<void>;
  reset: () => void;
  notice: string;
  setNotice: (s: string) => void;
  live: boolean;
  loadError: string;
};
const Context = createContext<Context | null>(null);
export function PrototypeProvider({
  children,
  bootstrap: mauveBootstrap,
}: {
  children: ReactNode;
  bootstrap?: ClubSnapshot | null;
}) {
  // The published snapshot is Mauve FC's. No other club may start from it.
  const isMauve = useClub()?.id === mauveClubId,
    bootstrap = isMauve ? mauveBootstrap : null;
  const auth = useAuth(),
    [data, setData] = useState<PrototypeData>(
      auth.live
        ? {
            version: 1,
            matches: bootstrap?.matches || [],
            players: bootstrap?.players || [],
            roster: bootstrap?.roster || [],
            history: [],
          }
        : initial,
    ),
    [seasons, setSeasons] = useState(
      auth.live ? bootstrap?.seasons || [] : sampleSeasons,
    ),
    [seasonId, setSeasonId] = useState(
      auth.live ? bootstrap?.seasons[0]?.id || "" : "fall-2026",
    ),
    [ready, setReady] = useState(Boolean(auth.live && bootstrap)),
    [notice, setNotice] = useState(""),
    [resetVersion, setResetVersion] = useState(0),
    [loadError, setLoadError] = useState("");
  const [connections, setConnections] = useState<LeagueConnection[]>(
    bootstrap?.leagues || (bootstrap?.league ? [bootstrap.league] : []),
  );
  const league = connections.find(
    (connection) => connection.seasonId === seasonId,
  );
  const identity = useRef("");
  const preferredSeason = useRef<string | null>(null);
  identity.current = `${auth.user?.id || ""}:${auth.roleKey}`;
  function apply(snapshot: ClubSnapshot, drafts: Record<string, Result> = {}) {
    setData({
      version: 1,
      matches: snapshot.matches,
      removedFixtures: snapshot.removedFixtures || [],
      players: snapshot.players,
      roster: snapshot.roster,
      drafts,
      history: [],
    });
    setSeasons(snapshot.seasons);
    setConnections(
      snapshot.leagues || (snapshot.league ? [snapshot.league] : []),
    );
    setSeasonId((id) => {
      const selected = preferredSeason.current;
      preferredSeason.current = null;
      return selected && snapshot.seasons.some((s) => s.id === selected)
        ? selected
        : snapshot.seasons.some((s) => s.id === id)
          ? id
          : snapshot.seasons[0]?.id || "";
    });
    setLoadError("");
  }
  function requireCaptain(season?: string) {
    if (!auth.captainOf(season)) throw new Error("Captain access required.");
  }
  async function refresh() {
    if (!auth.live || !clubId) return;
    const owner = identity.current;
    const snapshot = auth.anyCaptain
      ? await readCaptainClub()
      : await readPublicClub();
    const drafts = auth.anyCaptain ? await readDrafts() : {};
    if (owner === identity.current) apply(snapshot, drafts);
  }
  useEffect(() => {
    if (!auth.live) {
      try {
        const saved = localStorage.getItem(KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as PrototypeData;
          const roster = parsed.players || samplePlayers;
          if (
            parsed.version === 1 &&
            Array.isArray(parsed.matches) &&
            parsed.matches.every(
              (m) =>
                typeof m.id === "string" &&
                (!m.result || validateResult(m.result, roster).length === 0),
            )
          ) {
            setData({
              ...parsed,
              players: roster,
              roster: parsed.roster || initial.roster,
              history: parsed.history || [],
            });
            setSeasons(parsed.seasons || sampleSeasons);
          }
        }
      } catch {
        setNotice(
          "Browser storage is unavailable. Changes will last for this visit.",
        );
      }
      setReady(true);
      return;
    }
    if (!clubId) {
      // Shared pages, such as sign-in, belong to no club.
      setReady(true);
      return;
    }
    if (auth.loading) return;
    let active = true;
    setReady(false);
    // Immediately discard any captain-only data when identity changes.
    setData({
      version: 1,
      matches: bootstrap?.matches || [],
      players: bootstrap?.players || [],
      roster: bootstrap?.roster || [],
      drafts: {},
      history: [],
    });
    if (!auth.configured) {
      setLoadError("Club data is being connected.");
      setReady(true);
      return;
    }
    void (async () => {
      try {
        const snapshot = auth.anyCaptain
            ? await readCaptainClub()
            : await readPublicClub(),
          drafts = auth.anyCaptain ? await readDrafts() : {};
        if (active) apply(snapshot, drafts);
      } catch {
        if (active)
          setLoadError("Club data could not be loaded. Please try again.");
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [auth.live, auth.user?.id, auth.roleKey, auth.loading]);
  useEffect(() => {
    if (ready && !auth.live)
      try {
        localStorage.setItem(KEY, JSON.stringify(data));
      } catch {
        setNotice(
          "Browser storage is unavailable. Changes will last for this visit.",
        );
      }
  }, [data, ready, auth.live]);
  useEffect(() => {
    if (!auth.live) return;
    try {
      const selected = localStorage.getItem(seasonKey());
      preferredSeason.current = selected;
      if (selected && seasons.some((s) => s.id === selected))
        setSeasonId(selected);
    } catch {
      /* current session selection still works */
    }
  }, [auth.live]);
  useEffect(() => {
    if (!ready || !seasons.some((s) => s.id === seasonId)) return;
    try {
      localStorage.setItem(seasonKey(), seasonId);
    } catch {
      /* optional preference */
    }
  }, [seasonId, seasons, ready]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  async function saveResult(id: string, result: Result) {
    const match = data.matches.find((m) => m.id === id);
    if (!match) throw new Error("Fixture not found.");
    const eligible = matchPlayers(data.players || [], data.roster || [], match);
    const errors = result.published
      ? validateResult(result, eligible)
      : validateDraft(result, eligible);
    if (errors.length) throw new Error(errors[0]);
    if (result.published && publishBlockedUntilKickoff(match, result))
      throw new Error("This game hasn’t been played yet. Publish the score after kickoff.");
    if (auth.live) {
      requireCaptain(match.seasonId);
      await writeResult(match, result);
      try {
        await refresh();
      } catch {
        setLoadError(
          "Saved successfully, but the latest club data could not be refreshed. Reload before making another edit.",
        );
      }
      return;
    }
    setData((previous) => {
      const before = previous.matches.find((m) => m.id === id)?.result,
        at = new Date().toISOString(),
        after = { ...result, updatedAt: at },
        drafts = { ...previous.drafts };
      if (after.published) delete drafts[id];
      else drafts[id] = after;
      return {
        ...previous,
        drafts,
        matches: after.published
          ? previous.matches.map((m) =>
              m.id === id ? { ...m, status: "completed", result: after } : m,
            )
          : previous.matches,
        history: [...previous.history, { matchId: id, at, before, after }],
      };
    });
  }
  async function changeGuest(
    matchId: string,
    revision: number,
    input: GuestInput,
  ) {
    const season = data.matches.find((m) => m.id === matchId)?.seasonId;
    if (!auth.live || !auth.captainOf(season))
      throw new Error("Captain access is required to manage game guests.");
    const owner = identity.current;
    const change = await writeMatchGuest(matchId, revision, input);
    if (owner !== identity.current)
      throw new Error(
        "Guest change saved. Sign in again to load the latest team record.",
      );
    setData((previous) => {
      if (owner !== identity.current) return previous;
      const players = [
        ...(previous.players || []).filter((p) => p.id !== change.player.id),
        change.player,
      ];
      const drafts = { ...(previous.drafts || {}) };
      const draft = drafts[matchId];
      if (draft && draft.baseRevision === revision)
        drafts[matchId] = {
          ...draft,
          baseRevision: change.revision,
          stats:
            change.action === "remove"
              ? draft.stats.filter((s) => s.playerId !== change.player.id)
              : draft.stats,
        };
      return {
        ...previous,
        players,
        drafts,
        matches: previous.matches.map((m) => applyGuestToMatch(m, change)),
      };
    });
    return change;
  }
  async function saveFixture(match: Match) {
    if (auth.live) {
      requireCaptain(match.seasonId);
      await writeFixture(match);
      await refresh();
    } else
      setData((d) => ({
        ...d,
        matches: d.matches.some((m) => m.id === match.id)
          ? d.matches.map((m) => (m.id === match.id ? match : m))
          : [...d.matches, match],
      }));
  }
  async function removeFixture(match: Match) {
    if (auth.live) {
      requireCaptain(match.seasonId);
      await writeFixtureRemoval(match, true);
      await refresh();
    } else
      setData((previous) => {
        const drafts = { ...previous.drafts };
        const draft = drafts[match.id];
        if (!match.source) delete drafts[match.id];
        else if (draft && (draft.baseRevision ?? 0) === (match.revision ?? 0))
          drafts[match.id] = {
            ...draft,
            baseRevision: (match.revision ?? 0) + 1,
          };
        return {
          ...previous,
          matches: previous.matches.filter((m) => m.id !== match.id),
          drafts,
          removedFixtures: match.source
            ? [
                ...(previous.removedFixtures || []),
                {
                  ...match,
                  source: match.source,
                  revision: (match.revision ?? 0) + 1,
                  removedAt: new Date().toISOString(),
                },
              ]
            : previous.removedFixtures,
        };
      });
  }
  async function restoreFixture(match: RemovedFixture) {
    if (auth.live) {
      requireCaptain(match.seasonId);
      await writeFixtureRemoval(match, false);
      await refresh();
    } else {
      const {
        removedAt: _removed,
        feedAvailable: _available,
        ...restored
      } = match;
      setData((previous) => {
        const drafts = { ...previous.drafts };
        const draft = drafts[match.id];
        if (draft && (draft.baseRevision ?? 0) === (match.revision ?? 0))
          drafts[match.id] = {
            ...draft,
            baseRevision: (match.revision ?? 0) + 1,
          };
        return {
          ...previous,
          drafts,
          matches: [
            ...previous.matches,
            { ...restored, revision: (match.revision ?? 0) + 1 },
          ].sort((a, b) => a.round - b.round),
          removedFixtures: previous.removedFixtures?.filter(
            (m) => m.id !== match.id,
          ),
        };
      });
    }
  }
  async function setSeasonComplete(
    id: string,
    revision: number,
    completed: boolean,
  ) {
    if (auth.live) {
      requireCaptain(id);
      await writeSeasonComplete(id, revision, completed);
      await refresh();
    } else {
      const updated = seasons.map((s) =>
        s.id === id
          ? {
              ...s,
              completed,
              revision: (s.revision ?? 0) + 1,
              completedAt: completed ? new Date().toISOString() : null,
              finalPosition: null,
            }
          : s,
      );
      setSeasons(updated);
      setData((previous) => ({ ...previous, seasons: updated }));
    }
  }
  async function savePlayer(player: Player) {
    if (auth.live) {
      requireCaptain(seasonId);
      await writePlayer(player, seasonId);
      await refresh();
    } else
      setData((d) => ({
        ...d,
        players: d.players?.some((p) => p.id === player.id)
          ? d.players.map((p) => (p.id === player.id ? player : p))
          : [...(d.players || []), player],
        roster: d.roster?.some(
          (sr) => sr.seasonId === seasonId && sr.playerId === player.id,
        )
          ? d.roster
          : [...(d.roster || []), { seasonId, playerId: player.id }],
      }));
  }
  async function previewSeasonPlayerRemoval(id: string, playerId: string) {
    if (!auth.live) return seasonPlayerRecord(data, id, playerId);
    requireCaptain(id);
    return readSeasonPlayerRecord(id, playerId);
  }
  async function removeSeasonPlayer(
    id: string,
    playerId: string,
    expected: SeasonPlayerRecord,
  ) {
    if (auth.live) {
      requireCaptain(id);
      await deleteSeasonPlayer(id, playerId, expected);
      try {
        await refresh();
      } catch {
        setLoadError(
          "Player removed, but the latest club data could not be refreshed. Reload before making another edit.",
        );
      }
    } else setData((previous) => withoutSeasonPlayer(previous, id, playerId));
    setResetVersion((version) => version + 1);
  }
  async function saveSeasonDetails(season: Season, details: SeasonDetails) {
    if (auth.live) {
      requireCaptain(season.id);
      await writeSeasonDetails(season, details);
      await refresh();
    } else {
      const updated = seasons.map((entry) =>
        entry.id === season.id
          ? {
              ...entry,
              ...details,
              name: details.name.trim() || `${details.term} ${details.year}`,
              settingsRevision: (entry.settingsRevision || 0) + 1,
              leagueTeams: entry.leagueTeams?.map((team) =>
                team.isOurs ? { ...team, name: details.teamName } : team,
              ),
            }
          : entry,
      );
      setSeasons(updated);
      setData((previous) => ({ ...previous, seasons: updated }));
    }
    setResetVersion((version) => version + 1);
  }
  async function deleteSeason(season: Season, confirmation: string) {
    if (confirmation.trim() !== season.name)
      throw new Error("Type the season label to confirm deletion.");
    if (auth.live) {
      if (!auth.owner) throw new Error("Owner access required.");
      await deleteClubSeason(season, confirmation);
      await refresh();
    } else {
      const remaining = seasons.filter((entry) => entry.id !== season.id);
      const removedIds = new Set([
        ...data.matches
          .filter((match) => match.seasonId === season.id)
          .map((match) => match.id),
        ...(data.removedFixtures || [])
          .filter((match) => match.seasonId === season.id)
          .map((match) => match.id),
      ]);
      setSeasons(remaining);
      setSeasonId((selected) =>
        selected === season.id ? remaining[0]?.id || "" : selected,
      );
      setConnections((current) =>
        current.filter((connection) => connection.seasonId !== season.id),
      );
      setData((previous) => ({
        ...previous,
        seasons: remaining,
        matches: previous.matches.filter(
          (match) => match.seasonId !== season.id,
        ),
        removedFixtures: previous.removedFixtures?.filter(
          (match) => match.seasonId !== season.id,
        ),
        roster: previous.roster?.filter(
          (entry) => entry.seasonId !== season.id,
        ),
        drafts: Object.fromEntries(
          Object.entries(previous.drafts || {}).filter(
            ([id]) => !removedIds.has(id),
          ),
        ),
        history: previous.history.filter(
          (entry) => !removedIds.has(entry.matchId),
        ),
      }));
    }
    setResetVersion((version) => version + 1);
  }
  function reset() {
    if (auth.live) return;
    setResetVersion((v) => v + 1);
    setData(structuredClone(initial));
    setSeasons(sampleSeasons);
    setSeasonId("fall-2026");
    setNotice("Demo reset. You’re back to the original sample season.");
  }
  return (
    <Context.Provider
      value={{
        league,
        ready,
        resetVersion,
        matches: data.matches,
        removedFixtures: data.removedFixtures || [],
        players: data.players || [],
        roster: data.roster || [],
        seasons,
        seasonId,
        setSeasonId,
        drafts: data.drafts || {},
        saveResult,
        saveFixture,
        removeFixture,
        restoreFixture,
        setSeasonComplete,
        savePlayer,
        previewSeasonPlayerRemoval,
        removeSeasonPlayer,
        saveSeasonDetails,
        deleteSeason,
        changeGuest,
        refresh,
        reset,
        notice,
        setNotice,
        live: auth.live,
        loadError,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function usePrototype() {
  const context = useContext(Context);
  if (!context) throw new Error("Club provider missing");
  return context;
}
