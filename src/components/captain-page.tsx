"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Eye,
  Info,
  Save,
  ShieldCheck,
} from "lucide-react";
import { resultHref } from "@/lib/matchday-link";
import { usePrototype } from "./prototype-provider";
import { date, time } from "@/lib/format";
import type { GuestChange, LineupPayload, Match, Result } from "@/lib/types";
import { validateDraft, validateResult } from "@/features/matches/validation";
import { PageHeading } from "./season-pages";
import { Crest, OpponentBadge } from "./brand";
import { MatchPlayerEditor } from "./match-player-editor";
import {
  blankResult as blank,
  expandResult as expand,
} from "@/features/matches/player-stats";
import { MatchGuests } from "./match-guests";
import { applyGuestToMatch, matchPlayers } from "@/lib/match-players";
import { ResultDecision } from "./result-decision";
import { useSeasonTeamName } from "./use-season-team-name";
import { orderMatches } from "@/features/matches/order";
import { defaultReportMatch, publishBlockedUntilKickoff } from "@/features/matches/kickoff";
type MatchdayEntry = {
  matchId: string;
  officialLineup?: LineupPayload;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
  onGuestChange: (change: GuestChange) => void;
  onPublished: () => Promise<void>;
};

export function CaptainPage({ matchday }: { matchday?: MatchdayEntry } = {}) {
  const teamName = useSeasonTeamName();
  const {
      matches,
      players: allPlayers,
      roster,
      live,
      seasonId,
      seasons,
      setSeasonId,
      drafts,
      saveResult,
      refresh,
      setNotice,
      ready,
      resetVersion,
    } = usePrototype(),
    fixtures = orderMatches(
      matches.filter(
        (m) =>
          m.status !== "cancelled" &&
          (matchday ? m.id === matchday.matchId : m.seasonId === seasonId),
      ),
    ),
    [selectedId, setSelectedId] = useState(""),
    [r, setR] = useState<Result>(() => blank([])),
    [step, setStep] = useState(0),
    [errors, setErrors] = useState<string[]>([]),
    [success, setSuccess] = useState(false),
    [dirty, setDirty] = useState(false),
    [saving, setSaving] = useState(false),
    [reportReload, setReportReload] = useState(0),
    [guestBusy, setGuestBusy] = useState(false);
  const matchQuery = useSearchParams().get("match");
  const handledRequest = useRef<string | null | undefined>(undefined);
  const match = fixtures.find((m) => m.id === selectedId);
  const players = matchPlayers(allPlayers, roster, match);
  const reportId = matchday?.matchId;
  const reportReady = !!fixtures[0];
  const reportDirty = matchday?.onDirty;
  const reportBusy = matchday?.onBusy;
  function load(m: Match) {
    const players = matchPlayers(allPlayers, roster, m);
    setSelectedId(m.id);
    setR({
      ...expand(drafts[m.id] || m.result || blank(players), players),
      baseRevision: drafts[m.id]?.baseRevision ?? m.revision ?? 0,
    });
    setStep(0);
    setErrors([]);
    setSuccess(false);
    setDirty(false);
  }
  function syncMatchUrl(id: string) {
    const url = new URL(window.location.href);
    if (url.searchParams.get("match") !== id) {
      url.searchParams.set("match", id);
      window.history.replaceState(null, "", url);
    }
  }
  useEffect(() => {
    if (!ready) return;
    if (reportId) {
      if (fixtures[0]) load(fixtures[0]);
      return;
    }
    // Observe router query changes, but read the actual URL here: static
    // exports can initially hydrate with an empty query from the built page.
    const requestedId = new URLSearchParams(window.location.search).get(
      "match",
    );
    const newRequest = handledRequest.current !== requestedId;
    const requested = matches.find(
      (m) => m.id === requestedId && m.status !== "cancelled",
    );
    // The public bootstrap can render before the captain snapshot arrives.
    // Keep an unresolved link intact while the private data loads.
    if (requested || !requestedId) handledRequest.current = requestedId;
    // An explicit review link can point to a different season. A manual
    // season change still selects a match from that season normally.
    if (newRequest && requested && requested.seasonId !== seasonId) {
      setSeasonId(requested.seasonId);
      return;
    }
    const chosen =
      fixtures.find((m) => m.id === requestedId) ||
      defaultReportMatch(fixtures);
    if (chosen) {
      load(chosen);
      if (!newRequest && requested && requested.seasonId !== seasonId)
        syncMatchUrl(chosen.id);
    }
  }, [matchQuery, seasonId, ready, resetVersion, reportId, reportReady, reportReload]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    reportDirty?.(dirty);
  }, [reportDirty, dirty]);
  useEffect(() => {
    reportBusy?.(saving || guestBusy);
  }, [reportBusy, saving, guestBusy]);
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
      }
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function patch(fields: Partial<Result>) {
    setR((prev) => ({ ...prev, ...fields }));
    setDirty(true);
    setErrors([]);
  }
  function changeScore(side: "home" | "away", value: number) {
    patch({
      [side]: value,
      ...(r.basis === "played"
        ? { [side === "home" ? "onFieldHome" : "onFieldAway"]: value }
        : {}),
    });
  }
  async function reloadReport() {
    if (dirty && !window.confirm("Discard the unsaved edits and load the latest match report?")) return;
    setSaving(true);
    try {
      await refresh();
      setReportReload((version) => version + 1);
    } catch {
      setErrors((current) => [...current, "Could not refresh the report. Try again."]);
    } finally {
      setSaving(false);
    }
  }
  async function save(published: boolean) {
    if (!match || saving || guestBusy) return;
    const next = { ...r, published },
      issues = published
        ? validateResult(next, players)
        : validateDraft(next, players);
    if (issues.length) {
      setErrors(issues);
      return;
    }
    try {
      setSaving(true);
      await saveResult(selectedId, next);
      setDirty(false);
      setR((previous) => ({
        ...previous,
        baseRevision:
          (previous.baseRevision ?? 0) + (live && published ? 1 : 0),
      }));
      if (published) {
        setSuccess(true);
        setNotice(
          live
            ? "Result published. Club record and player stats updated."
            : "Sample result published. Club record and player stats updated.",
        );
        await matchday?.onPublished();
      } else
        setNotice(
          live
            ? "Private draft saved. Public stats are unchanged."
            : "Draft saved in this browser. Public stats are unchanged.",
        );
    } catch (error) {
      setErrors([
        error instanceof Error ? error.message : "Could not save result.",
      ]);
    } finally {
      setSaving(false);
    }
  }
  function next() {
    if (step === 0) {
      const scoreErrors = validateResult({
        ...r,
        scorers: "unrecorded",
        attendance: "unrecorded",
        assists: "unrecorded",
        stats: [],
        ownGoals: 0,
      }).filter((e) => !e.startsWith("Complete"));
      if (scoreErrors.length) {
        setErrors(scoreErrors);
        return;
      }
    }
    if (step === 1) {
      const issues = validateResult(r, players);
      if (issues.length) {
        setErrors(issues);
        return;
      }
    }
    setErrors([]);
    setStep(step + 1);
  }
  const goals = r.stats.reduce((n, s) => n + s.goals, 0),
    attended = r.stats.filter((s) => s.appeared).length;
  const notPlayed = !!match && publishBlockedUntilKickoff(match, r);
  const timeZone = seasons.find((s) => s.id === match?.seasonId)?.timeZone;
  if (matchday && !ready) return <p role="status">Loading match report…</p>;
  if (matchday && !reportReady)
    return <p role="status">This fixture’s captain record is unavailable. Refresh the team to try again.</p>;
  if (matchday && !match) return <p role="status">Loading match report…</p>;
  return (
    <div
      id="result-editor"
      className={matchday ? "captain-page matchday-entry" : "section page-section captain-page"}
    >
      {!matchday && (
        <PageHeading
          eyebrow="THE CAPTAIN’S CORNER"
          title="From final whistle to final score."
          description="A minute for the basics. A little more for the moments that mattered."
        />
      )}
      {!live && (
        <div className="prototype-notice">
          <ShieldCheck size={20} />
          <div>
            <strong>Captain’s area · open demo</strong>
            <p>
              Try the workflow with fictional data. Edits stay in this browser.
              Live captain sign-in is available once the club is connected.
            </p>
          </div>
        </div>
      )}
      {live && match?.source && !matchday && (
        <p className="help-text">
          {match.needsReview
            ? `LeagueApps currently reports ${match.leagueScore ? `${match.leagueScore.home}–${match.leagueScore.away}` : "no final score"}. Your published result is preserved for review.`
            : "The league score is imported automatically. Add attendance, goals and assists here. Once you publish, your result and player details are protected from automatic changes."}
        </p>
      )}
      {!fixtures.length ? (
        <div className="empty-state">
          <h2>Set the first kickoff.</h2>
          <p>Add a fixture before recording a result.</p>
          <Link className="button" href="/captain/fixtures/">
            Add fixture
          </Link>
        </div>
      ) : success ? (
        <section className="publish-success">
          <CheckCircle2 size={52} />
          <span className="eyebrow">THAT’S IN THE BOOKS</span>
          <h2>Another chapter, published.</h2>
          <p>
            {teamName} {r.home} – {r.away} {match?.opponent}
          </p>
          <ResultDecision result={r} />
          <p>The club record, player totals, and charts are up to date.</p>
          <div className="button-row">
            <Link className="button" href={match ? resultHref(match.id) : "/results/"}>
              See the result <ArrowUpRight size={16} />
            </Link>
            <Link className="button secondary" href="/stats/">
              Explore updated stats <ArrowUpRight size={16} />
            </Link>
            <button
              className="text-link"
              onClick={() => {
                setSuccess(false);
                setStep(0);
              }}
            >
              Make a correction <ArrowRight size={15} />
            </button>
          </div>
        </section>
      ) : (
        <div className="entry-layout">
          <section className="entry-main">
            {!matchday ? (
              <label className="fixture-select">
                <span className="eyebrow">CHOOSE A MATCH</span>
                <select
                  aria-label="Choose a match"
                  disabled={saving || guestBusy}
                  value={selectedId}
                  onChange={(e) => {
                    if (
                      dirty &&
                      !window.confirm(
                        "Leave these unsaved changes? Save a draft to keep them.",
                      )
                    )
                      return;
                    const m = fixtures.find((m) => m.id === e.target.value);
                    if (m) {
                      load(m);
                      // Keep the URL in sync so returning to the same review
                      // link works after choosing another match here.
                      syncMatchUrl(m.id);
                    }
                  }}
                >
                  {fixtures.map((m) => (
                    <option value={m.id} key={m.id}>
                      {date(m.kickoff)} · {m.opponent}
                      {drafts[m.id]
                        ? " · Draft"
                        : m.result?.published
                          ? " · Published"
                          : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="matchday-report-heading">
                <h3>Match report</h3>
                {match && drafts[match.id] && <span className="pill">Private draft</span>}
              </div>
            )}
            {match && (
              <MatchGuests
                key={match.id}
                match={match}
                players={allPlayers}
                revision={r.baseRevision}
                disabled={saving || guestBusy}
                canRemove={!dirty}
                onBusy={setGuestBusy}
                onChange={(change) => {
                  const pool = matchPlayers(
                    [
                      ...allPlayers.filter((p) => p.id !== change.player.id),
                      change.player,
                    ],
                    roster,
                    applyGuestToMatch(match, change),
                  );
                  setR((current) => ({
                    ...expand(current, pool),
                    baseRevision: change.revision,
                  }));
                  matchday?.onGuestChange(change);
                  setErrors([]);
                }}
              />
            )}
            <ol className="entry-steps">
              {["The score", "The squad", "Preview & publish"].map((s, i) => (
                <li
                  key={s}
                  className={step === i ? "current" : step > i ? "done" : ""}
                >
                  <span>{step > i ? <Check size={14} /> : i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
            {errors.length > 0 && (
              <div role="alert" className="form-errors">
                <strong>A quick check before we continue.</strong>
                <ul>
                  {errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
                {matchday && errors.some((error) => error.includes("changed since")) && (
                  <button
                    type="button"
                    className="text-link"
                    disabled={saving}
                    onClick={() => void reloadReport()}
                  >
                    Reload latest report
                  </button>
                )}
              </div>
            )}
            {step === 0 && (
              <div className="entry-step">
                <span className="eyebrow">01 / THE SCORE</span>
                <h2>{matchday && match?.source ? "Review the final score" : "How did we finish?"}</h2>
                <p>
                  Enter the official result. You can add player details next.
                </p>
                {notPlayed && match && (
                  <p className="kickoff-note" role="status">
                    <Info size={17} aria-hidden="true" />
                    <span>
                      This game hasn’t been played yet. You can enter the score
                      after kickoff on {date(match.kickoff, "long", timeZone)} at{" "}
                      {time(match.kickoff, timeZone)}. To record a forfeit or
                      league adjustment now, change the result basis.
                    </span>
                  </p>
                )}
                {matchday && match?.source && (
                  <div className="matchday-feed-review">
                    <strong>
                      {match.leagueScore
                        ? `LeagueApps reports ${match.leagueScore.home}–${match.leagueScore.away}${match.leagueScore.basis === "forfeit" ? " (forfeit)" : ""}`
                        : "LeagueApps has no final score"}
                    </strong>
                    {match.needsReview && (
                      <p>The published score is held for review. Confirm the score you want to keep.</p>
                    )}
                    {match.leagueScore?.basis === "played" &&
                      r.basis === "played" &&
                      (r.home !== match.leagueScore.home || r.away !== match.leagueScore.away) && (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => {
                            const { home, away } = match.leagueScore!;
                            patch({ home, away, onFieldHome: home, onFieldAway: away });
                          }}
                        >
                          Use LeagueApps score
                        </button>
                      )}
                  </div>
                )}
                <div className="score-entry">
                  <label>
                    <Crest />
                    <strong>{teamName}</strong>
                    <span className="sr-only">{teamName} official score</span>
                    <input
                      aria-label={`${teamName} official score`}
                      type="number"
                      min="0"
                      max="99"
                      value={Number.isNaN(r.home) ? "" : r.home}
                      onChange={(e) =>
                        changeScore("home", e.target.valueAsNumber)
                      }
                    />
                  </label>
                  <span className="score-dash">–</span>
                  <label>
                    <OpponentBadge
                      code={match?.opponentCode || "FC"}
                      color={match?.color || "#557285"}
                    />
                    <strong>{match?.opponent || "Opponent"}</strong>
                    <span className="sr-only">Opponent official score</span>
                    <input
                      aria-label="Opponent official score"
                      type="number"
                      min="0"
                      max="99"
                      value={Number.isNaN(r.away) ? "" : r.away}
                      onChange={(e) =>
                        changeScore("away", e.target.valueAsNumber)
                      }
                    />
                  </label>
                </div>
                <label className="form-field">
                  <span>Result basis</span>
                  <select
                    aria-label="Result basis"
                    value={r.basis}
                    onChange={(e) => {
                      const basis = e.target.value as Result["basis"];
                      patch({
                        basis,
                        ...(basis !== "played"
                          ? { decision: "regulation", penaltyOutcome: null }
                          : {}),
                        ...(basis === "played"
                          ? { onFieldHome: r.home, onFieldAway: r.away }
                          : {
                              onFieldHome: 0,
                              onFieldAway: 0,
                              attendance: "unrecorded",
                              scorers: "unrecorded",
                              assists: "unrecorded",
                              ownGoals: 0,
                              stats: blank(players).stats,
                            }),
                      });
                    }}
                  >
                    <option value="played">Played · score on the field</option>
                    <option value="forfeit">
                      Forfeit · official adjustment
                    </option>
                    <option value="adjusted">Other official adjustment</option>
                  </select>
                </label>
                {r.basis === "played" && (
                  <fieldset className="decision-settings">
                    <legend>Match decision</legend>
                    <div className="field-pair">
                      <label className="form-field">
                        <span>Decided in</span>
                        <select
                          aria-label="Decided in"
                          value={r.decision ?? "regulation"}
                          onChange={(e) =>
                            patch({
                              decision: e.target.value as Result["decision"],
                              penaltyOutcome:
                                e.target.value === "penalties"
                                  ? (r.penaltyOutcome ?? "W")
                                  : null,
                            })
                          }
                        >
                          <option value="regulation">Regulation time</option>
                          <option value="overtime">Overtime</option>
                          <option value="penalties">Penalty shootout</option>
                        </select>
                      </label>
                      {r.decision === "penalties" && (
                        <label className="form-field">
                          <span>Penalty result</span>
                          <select
                            aria-label="Penalty result"
                            value={r.penaltyOutcome ?? "W"}
                            onChange={(e) =>
                              patch({
                                penaltyOutcome: e.target.value as "W" | "L",
                              })
                            }
                          >
                            <option value="W">Win on penalties</option>
                            <option value="L">Loss on penalties</option>
                          </select>
                        </label>
                      )}
                    </div>
                    <p>
                      {r.decision === "penalties"
                        ? "Enter the tied match score before the shootout. Shootout kicks do not count toward team or player goals."
                        : r.decision === "overtime"
                          ? "Include overtime goals in the final score. A draw after overtime is allowed."
                          : "Win, draw or loss follows the final score."}
                    </p>
                    <ResultDecision result={r} />
                  </fieldset>
                )}
                {r.basis !== "played" && (
                  <div className="adjustment-fields">
                    <div className="field-pair">
                      <label className="form-field">
                        <span>On-field Mauve goals</span>
                        <input
                          type="number"
                          min="0"
                          max="99"
                          value={r.onFieldHome}
                          onChange={(e) =>
                            patch({ onFieldHome: e.target.valueAsNumber })
                          }
                        />
                      </label>
                      <label className="form-field">
                        <span>On-field opponent goals</span>
                        <input
                          type="number"
                          min="0"
                          max="99"
                          value={r.onFieldAway}
                          onChange={(e) =>
                            patch({ onFieldAway: e.target.valueAsNumber })
                          }
                        />
                      </label>
                    </div>
                    <label className="form-field">
                      <span>Adjustment reason</span>
                      <textarea
                        value={r.reason}
                        onChange={(e) => patch({ reason: e.target.value })}
                        placeholder="Why does the official score differ?"
                      />
                    </label>
                    <p className="help-text">
                      For an unplayed forfeit, leave on-field goals at zero. No
                      player appearances or goals are inferred.
                    </p>
                  </div>
                )}
              </div>
            )}
            {step === 1 && (
              <div className="entry-step squad-entry">
                <span className="eyebrow">02 / THE SQUAD</span>
                <h2>Who made it happen?</h2>
                <p>
                  Record what you know. Leave the rest marked as not recorded.
                </p>
                <MatchPlayerEditor
                  players={players}
                  guestPlayerIds={match?.guestPlayerIds}
                  result={r}
                  onChange={patch}
                  officialLineup={matchday?.officialLineup}
                />
              </div>
            )}
            {step === 2 && (
              <div className="entry-step preview-step">
                <span className="eyebrow">03 / ONE LAST LOOK</span>
                <h2>Ready for the club?</h2>
                <p>
                  Publishing updates the result and all related statistics
                  together.
                </p>
                <div className="result-preview">
                  <span className="eyebrow">
                    FULL TIME · {date(match?.kickoff || null)}
                  </span>
                  <div>
                    <Crest />
                    <strong>
                      {r.home} – {r.away}
                    </strong>
                    <OpponentBadge
                      code={match?.opponentCode || "FC"}
                      color={match?.color || "#557285"}
                    />
                  </div>
                  <h3>
                    {teamName} vs {match?.opponent}
                  </h3>
                  <ResultDecision result={r} />
                </div>
                <dl className="publish-summary">
                  <div>
                    <dt>Result basis</dt>
                    <dd>
                      {r.basis === "played"
                        ? "Played"
                        : `${r.basis} · ${r.reason}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Attendance</dt>
                    <dd>
                      {r.attendance === "unrecorded"
                        ? "Not recorded"
                        : `${attended} recorded · ${r.attendance}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Goals attributed</dt>
                    <dd>
                      {goals + r.ownGoals} / {r.onFieldHome} · {r.scorers}
                    </dd>
                  </div>
                  <div>
                    <dt>Assists</dt>
                    <dd>
                      {r.assists === "unrecorded" ? "Not recorded" : r.assists}
                    </dd>
                  </div>
                </dl>
                {r.stats
                  .filter((s) => s.goals > 0)
                  .map((s) => (
                    <div className="preview-scorer" key={s.playerId}>
                      <span>
                        {players.find((p) => p.id === s.playerId)?.name}
                      </span>
                      <strong>
                        {s.goals} {s.goals === 1 ? "goal" : "goals"}
                      </strong>
                    </div>
                  ))}
                {match?.result?.published && (
                  <div className="correction-note">
                    <Info size={17} /> This corrects the existing result. Player
                    and club totals will be recalculated.
                  </div>
                )}
              </div>
            )}
            <div className="entry-footer">
              <button
                className="text-link"
                disabled={saving || guestBusy}
                onClick={() => void save(false)}
              >
                <Save size={16} /> Save draft
              </button>
              <div>
                {step > 0 && (
                  <button
                    className="button secondary"
                    onClick={() => {
                      setStep(step - 1);
                      setErrors([]);
                    }}
                  >
                    <ArrowLeft size={16} /> Back
                  </button>
                )}
                {step < 2 ? (
                  <button className="button" disabled={notPlayed} onClick={next}>
                    {step === 0 ? "Add player details" : "Preview result"}
                    {step === 0 ? <ArrowRight size={16} /> : <Eye size={16} />}
                  </button>
                ) : (
                  <button
                    disabled={saving || guestBusy || notPlayed}
                    className="button"
                    onClick={() => void save(true)}
                  >
                    {saving
                      ? "Publishing…"
                      : live
                        ? "Publish result"
                        : "Publish sample result"}{" "}
                    <Check size={16} />
                  </button>
                )}
              </div>
            </div>
          </section>
          {!matchday && (
            <aside className="entry-aside">
              <span className="eyebrow">A GOOD MATCH REPORT</span>
              <h3>
                Keep it simple.
                <br />
                Make it count.
              </h3>
              <div>
                <span className="aside-step">01</span>
                <p>
                  <strong>Start with the score.</strong>The result is enough to
                  update the club record.
                </p>
              </div>
              <div>
                <span className="aside-step">02</span>
                <p>
                  <strong>Capture what you know.</strong>Unknown stats stay
                  unknown. You can add the details later.
                </p>
              </div>
              <div>
                <span className="aside-step">03</span>
                <p>
                  <strong>Preview, then publish.</strong>Corrections update every
                  affected view.
                </p>
              </div>
              <p className="aside-note">
                {live
                  ? "Private drafts and corrections are saved to the club account."
                  : "Demo drafts and corrections are saved in this browser. Reset the demo any time."}
              </p>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
