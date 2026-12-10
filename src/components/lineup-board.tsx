"use client";
import { useEffect, useState } from "react";
import { useAuth } from "./auth/auth-provider";
import { LineupExport } from "./lineup-export";
import {
  defaultFormation,
  formations,
  formationsForCount,
  lineupPlayerCounts,
  seasonPlayerCount,
} from "@/lib/formations";
import {
  changeFormation,
  formationRows,
  positionSubstitutes,
  slotPosition,
  sheetName,
  withoutBenchPosition,
} from "@/lib/lineup-sheet";
import {
  deleteLineupSuggestion,
  postLineupSuggestion,
  unshareLineup,
  writeLineup,
} from "@/lib/supabase/repository";
import {
  preferredPositions,
  type PreferredPosition,
  type Formation,
  type LineupPayload,
  type LineupPost,
  type Match,
  type MatchLineup,
  type Player,
} from "@/lib/types";

const empty = (formation: Formation): LineupPayload => ({
  formation,
  starters: Array(formations[formation].length).fill(null),
  bench: [],
});
const postedAt = (value: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  }).format(new Date(value));
const optionLabel = (post: LineupPost, index: number) =>
  `${index === 0 ? "Latest · " : ""}${post.authorName} · ${post.payload.formation} · ${postedAt(post.createdAt)}`;

export function LineupBoard({
  match,
  seasonFormat,
  lineup,
  posts,
  players,
  onRefresh,
  onDirty,
}: {
  match: Match;
  seasonFormat?: string;
  lineup?: MatchLineup;
  posts: LineupPost[];
  players: Player[];
  onRefresh: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const auth = useAuth(),
    [view, setView] = useState("latest"),
    [composer, setComposer] = useState<LineupPayload | null>(null),
    [revision, setRevision] = useState(0),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [nameOverride, setNameOverride] = useState<boolean | null>(null),
    [numbersOverride, setNumbersOverride] = useState<boolean | null>(null);
  const seasonCount = seasonPlayerCount(seasonFormat);
  const official = posts.filter((p) => p.kind === "official"),
    suggestions = posts.filter((p) => p.kind === "suggestion"),
    selected =
      view === "latest" ? official[0] : posts.find((p) => p.id === view),
    savedDraft =
      view === "draft" && auth.captain && lineup?.hasDraft
        ? lineup.payload
        : null,
    payload = composer || savedDraft || selected?.payload || empty(defaultFormation(seasonCount)),
    count = formations[payload.formation].length,
    firstNames = nameOverride ?? payload.firstNamesOnly ?? false,
    hideNumbers = numbersOverride ?? payload.hideNumbers ?? false,
    editing = composer !== null,
    complete = payload.starters.length === count && payload.starters.every(Boolean),
    label = editing
      ? auth.captain
        ? "Captain draft"
        : "Lineup suggestion"
      : savedDraft
        ? "Captain draft"
        : selected?.kind === "official"
          ? "Official lineup"
          : "Team suggestion";
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  useEffect(() => {
    if (
      view !== "latest" &&
      view !== "draft" &&
      !posts.some((p) => p.id === view) &&
      !editing
    )
      setView("latest");
  }, [posts, view, editing]);
  useEffect(() => {
    if (view === "draft" && auth.captain && lineup?.hasDraft && !composer) {
      setComposer(lineup.payload);
      setRevision(lineup.revision || 0);
    }
  }, [view, lineup, auth.captain, composer]);
  function clearChanges() {
    setNameOverride(null);
    setNumbersOverride(null);
    setDirty(false);
    onDirty(false);
    setError("");
    setNotice("");
  }
  function canLeave() {
    return !dirty || window.confirm("Discard unsaved lineup changes?");
  }
  function choose(next: string) {
    if (!canLeave()) return;
    setComposer(null);
    setView(next);
    clearChanges();
  }
  function begin() {
    const draft = count === seasonCount
      ? payload
      : changeFormation(payload, defaultFormation(seasonCount));
    setComposer(
      structuredClone({ ...draft, firstNamesOnly: firstNames, hideNumbers }),
    );
    setRevision(lineup?.revision || 0);
    clearChanges();
  }
  function change(next: LineupPayload) {
    setComposer(next);
    setDirty(true);
    onDirty(true);
    setError("");
    setNotice("");
  }
  async function save(publish: boolean) {
    setBusy(true);
    setError("");
    try {
      await writeLineup(match.id, revision, payload, publish);
      await onRefresh();
      setComposer(null);
      clearChanges();
      setView(publish ? "latest" : "draft");
      setNotice(
        publish
          ? "Official lineup shared with the team."
          : "Private captain draft saved.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save lineup.");
    } finally {
      setBusy(false);
    }
  }
  async function post() {
    setBusy(true);
    setError("");
    try {
      const id = await postLineupSuggestion(match.id, payload);
      await onRefresh();
      setComposer(null);
      clearChanges();
      setView(id);
      setNotice("Your suggestion is now visible to the team.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not post suggestion.");
    } finally {
      setBusy(false);
    }
  }
  async function removeSuggestion() {
    if (
      !selected ||
      !window.confirm("Remove this suggestion from the team area?")
    )
      return;
    setBusy(true);
    setError("");
    try {
      await deleteLineupSuggestion(selected.id);
      await onRefresh();
      choose("latest");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove suggestion.");
    } finally {
      setBusy(false);
    }
  }
  async function unshare() {
    if (
      !window.confirm(
        "Unshare all official versions for this match? Your captain draft will be kept.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await unshareLineup(match.id, lineup?.revision || 0);
      await onRefresh();
      setComposer(null);
      clearChanges();
      setView("latest");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not unshare lineup.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="lineup-panel">
      <div className="lineup-heading">
        <div>
          <span className="eyebrow">{count}v{count}</span>
          <h3>
            {editing
              ? "Set the shape."
              : savedDraft
                ? "Your private draft."
                : selected
                  ? selected.kind === "official"
                    ? "The captain’s match plan."
                    : "An idea from the team."
                  : "Make a match plan."}
          </h3>
        </div>
        <span className="pill">
          {editing
            ? dirty
              ? "UNSAVED"
              : view === "draft"
                ? "PRIVATE DRAFT"
                : "BUILDING"
            : selected?.kind === "official"
              ? "OFFICIAL"
              : selected
                ? "SUGGESTION"
                : "NO LINEUP YET"}
        </span>
      </div>
      <div className="lineup-selectors">
        <label className="form-field">
          <span>Official lineups</span>
          <select
            disabled={busy}
            value={!editing && selected?.kind === "official" ? selected.id : ""}
            onChange={(e) => choose(e.target.value || "latest")}
          >
            <option value="">
              {official.length
                ? "Choose an official lineup"
                : "No official lineups posted"}
            </option>
            {official.map((p, i) => (
              <option key={p.id} value={p.id}>
                {optionLabel(p, i)}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          <span>Team suggestions</span>
          <select
            disabled={busy}
            value={
              !editing && selected?.kind === "suggestion" ? selected.id : ""
            }
            onChange={(e) => choose(e.target.value || "latest")}
          >
            <option value="">
              {suggestions.length
                ? "Choose a team suggestion"
                : "No suggestions posted yet"}
            </option>
            {suggestions.map((p, i) => (
              <option key={p.id} value={p.id}>
                {optionLabel(p, i)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!editing && selected && (
        <p className="help-text lineup-source">
          {selected.kind === "official" ? "Posted by captain" : "Suggested by"}{" "}
          {selected.authorName} · {postedAt(selected.createdAt)} ET
        </p>
      )}
      {!editing && (
        <div className="button-row lineup-start-actions">
          <button className="button small" disabled={busy} onClick={begin}>
            {selected ? "Create a lineup from this" : "Create a lineup"}
          </button>
          {auth.captain && lineup?.hasDraft && (
            <button
              className="button secondary small"
              disabled={busy}
              onClick={() => choose("draft")}
            >
              Open private draft
            </button>
          )}
        </div>
      )}
      {editing && (
        <>
          <div className="lineup-format-controls">
            <label className="form-field">
              <span>Players per side</span>
              <select
                disabled={busy}
                value={count}
                onChange={(e) => change(changeFormation(payload, defaultFormation(Number(e.target.value))))}
              >
                {lineupPlayerCounts.map((size) => (
                  <option key={size} value={size}>
                    {size}v{size}{size === seasonCount ? " · Season default" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Formation</span>
              <select
                disabled={busy}
                value={payload.formation}
                onChange={(e) => change(changeFormation(payload, e.target.value as Formation))}
              >
                {formationsForCount(count).map((formation) => (
                  <option key={formation}>{formation}</option>
                ))}
              </select>
            </label>
          </div>
          <details className="lineup-position-roles">
            <summary>Customize position roles</summary>
            <div className="lineup-position-fields">
              {formations[payload.formation].map(
                (slot, index) =>
                  slot.label !== "GK" && (
                    <label key={slot.label} className="form-field">
                      <span>{slot.label} position role</span>
                      <select
                        disabled={busy}
                        value={payload.slotPositions?.[index] || ""}
                        onChange={(e) => {
                          const slotPositions = { ...payload.slotPositions };
                          if (e.target.value)
                            slotPositions[index] = e.target
                              .value as PreferredPosition;
                          else delete slotPositions[index];
                          change({ ...payload, slotPositions });
                        }}
                      >
                        <option value="">
                          Default ·{" "}
                          {
                            slotPosition(
                              { formation: payload.formation },
                              index,
                            ).name
                          }
                        </option>
                        {preferredPositions
                          .filter((position) => position !== "Goalkeeper")
                          .map((position) => (
                            <option key={position}>{position}</option>
                          ))}
                      </select>
                    </label>
                  ),
              )}
            </div>
          </details>
          <p className="help-text">
            {auth.captain
              ? "Save a private draft, post an idea, or publish an official lineup. The team sees only posted versions."
              : "Try a formation and post it as a suggestion. Unposted changes last only while this page is open. Only the captain can save private drafts or publish official lineups."}
          </p>
        </>
      )}
      <label className="sheet-name-toggle">
        <input
          type="checkbox"
          checked={firstNames}
          disabled={busy}
          onChange={(e) =>
            editing
              ? change({ ...payload, firstNamesOnly: e.target.checked })
              : setNameOverride(e.target.checked)
          }
        />
        <span>
          First names only on team sheet
          <small>
            Applies to the formation, substitutes and exported image.
          </small>
        </span>
      </label>
      <label className="sheet-name-toggle">
        <input
          type="checkbox"
          checked={hideNumbers}
          disabled={busy}
          onChange={(e) =>
            editing
              ? change({ ...payload, hideNumbers: e.target.checked })
              : setNumbersOverride(e.target.checked)
          }
        />
        <span>
          Hide jersey numbers
          <small>
            Starter names take the main boxes, with substitutes beneath.
          </small>
        </span>
      </label>
      <div
        className={`formation-pitch formation-team-sheet${hideNumbers ? " formation-no-numbers" : ""}`}
        aria-label={`${payload.formation} formation`}
      >
        <div className="pitch-boundary" />
        <div className="pitch-halfway" />
        <div className="pitch-circle" />
        <div className="pitch-goal-area top" />
        <div className="pitch-goal-area bottom" />
        {formationRows(payload.formation).map((row, rowIndex) => (
          <div className="formation-row" key={rowIndex} data-slots={row.length}>
            {row.map((slot) => {
              const i = slot.index,
                player = players.find((p) => p.id === payload.starters[i]);
              const subs = positionSubstitutes(payload, i, players);
              const role = slotPosition(payload, i);
              return (
                <div className="formation-slot" key={i} data-slot={slot.label}>
                  <span className="formation-position" title={role.name}>
                    {role.code}
                  </span>
                  {!hideNumbers && (
                    <span className="formation-player-number">
                      {player?.number ?? "—"}
                    </span>
                  )}
                  {editing ? (
                    <select
                      aria-label={`Starter ${slot.label}`}
                      disabled={busy}
                      value={payload.starters[i] || ""}
                      onChange={(e) => {
                        const starters = [...payload.starters];
                        starters[i] = e.target.value || null;
                        change({
                          ...payload,
                          starters,
                          bench: payload.bench.filter(
                            (id) => id !== e.target.value,
                          ),
                          benchPositions: withoutBenchPosition(
                            payload,
                            e.target.value,
                          ),
                        });
                      }}
                    >
                      <option value="">Choose player</option>
                      {players
                        .filter(
                          (p) =>
                            p.id === payload.starters[i] ||
                            !payload.starters.includes(p.id),
                        )
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {hideNumbers ? "" : `#${p.number} `}
                            {sheetName(p, firstNames)}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <strong className="formation-starter-name">
                      {player ? sheetName(player, firstNames) : "Unassigned"}
                    </strong>
                  )}
                  {subs.length > 0 && (
                    <ul
                      className="formation-position-subs"
                      aria-label={`Substitutes for ${slot.label}`}
                    >
                      {subs.map((sub) => (
                        <li key={sub.id}>
                          <span className="position-sub-label">
                            {hideNumbers ? "SUB" : `SUB · #${sub.number}`}
                          </span>
                          <span>{sheetName(sub, firstNames)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="lineup-bench">
        <h4>Substitutes</h4>
        {editing ? (
          <>
            <p className="help-text">
              Choose your substitutes, then place any of them below a starter on
              the pitch. Everyone selected stays in the substitutes list too.
            </p>
            <div className="bench-options bench-position-options">
              {players
                .filter((p) => !payload.starters.includes(p.id))
                .map((p) => (
                  <div
                    className={`bench-player-choice ${payload.bench.includes(p.id) ? "is-selected" : ""}`}
                    key={p.id}
                  >
                    <label>
                      <input
                        type="checkbox"
                        checked={payload.bench.includes(p.id)}
                        disabled={busy}
                        onChange={(e) =>
                          change({
                            ...payload,
                            bench: e.target.checked
                              ? [...payload.bench, p.id]
                              : payload.bench.filter((id) => id !== p.id),
                            benchPositions: e.target.checked
                              ? payload.benchPositions
                              : withoutBenchPosition(payload, p.id),
                          })
                        }
                      />
                      {hideNumbers ? "" : `#${p.number} `}
                      {sheetName(p, firstNames)}
                    </label>
                    {payload.bench.includes(p.id) && (
                      <label className="bench-position-field">
                        <span>Position on sheet</span>
                        <select
                          aria-label={`Substitute position for ${p.name}`}
                          disabled={busy}
                          value={payload.benchPositions?.[p.id] ?? ""}
                          onChange={(e) =>
                            change({
                              ...payload,
                              benchPositions:
                                e.target.value === ""
                                  ? withoutBenchPosition(payload, p.id)
                                  : {
                                      ...payload.benchPositions,
                                      [p.id]: Number(e.target.value),
                                    },
                            })
                          }
                        >
                          <option value="">General substitutes</option>
                          {formations[payload.formation].map((slot, i) => (
                            <option key={i} value={i}>
                              {slotPosition(payload, i).name} · {slot.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                ))}
            </div>
          </>
        ) : (
          <ul className="sheet-bench-list">
            {payload.bench.map((id) => {
              const player = players.find((p) => p.id === id);
              if (!player) return null;
              const index = payload.benchPositions?.[id];
              return (
                <li key={id}>
                  {!hideNumbers && (
                    <span className="bench-shirt">#{player.number}</span>
                  )}
                  <span>{sheetName(player, firstNames)}</span>
                  {index !== undefined && (
                    <span className="bench-role">
                      {slotPosition(payload, index).code}
                    </span>
                  )}
                </li>
              );
            })}
            {!payload.bench.length && <li>No substitutes named.</li>}
          </ul>
        )}
      </div>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="lineup-notice" role="status">
          {notice}
        </p>
      )}
      <div className="button-row lineup-actions">
        {editing && (
          <>
            {auth.captain && (
              <button
                className="button secondary small"
                disabled={busy}
                onClick={() => void save(false)}
              >
                Save lineup draft
              </button>
            )}
            {auth.captain && (
              <button
                className="button small"
                disabled={busy || !complete}
                onClick={() => void save(true)}
              >
                {busy ? "Saving…" : "Publish official lineup"}
              </button>
            )}
            <button
              className="button secondary small"
              disabled={busy || !complete}
              onClick={() => void post()}
            >
              Post suggestion
            </button>
          </>
        )}
        <LineupExport
          key={`${match.id}:${view}:${editing}`}
          match={match}
          payload={{ ...payload, firstNamesOnly: firstNames, hideNumbers }}
          players={players}
          label={label}
        />
        {editing && (
          <button
            className="text-link"
            disabled={busy}
            onClick={() => choose("latest")}
          >
            Cancel editing
          </button>
        )}
        {!editing && selected?.canDelete && (
          <button
            className="text-link"
            disabled={busy}
            onClick={() => void removeSuggestion()}
          >
            Remove suggestion
          </button>
        )}
        {!editing &&
          auth.captain &&
          lineup?.shared &&
          selected?.kind === "official" && (
            <button
              className="text-link"
              disabled={busy}
              onClick={() => void unshare()}
            >
              Unshare official lineups
            </button>
          )}
      </div>
      {editing && !complete && (
        <p className="help-text">
          Choose all {count} starters before posting. You can export an incomplete
          formation.
        </p>
      )}
    </article>
  );
}
