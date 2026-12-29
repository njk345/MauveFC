"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Pencil, Trophy } from "lucide-react";
import { decisionLabel } from "@/features/matches/decisions";
import { playoffRounds } from "@/features/matches/playoffs";
import type { ResultCard } from "@/lib/result-image";
import type { Match, Result } from "@/lib/types";
import {
  castMatchMvpVote,
  readMatchStory,
  saveMatchStory,
  type MatchStory,
  type RecapDraft,
} from "@/lib/supabase/match-story";
import { useAuth } from "./auth/auth-provider";
import { ResultShare } from "./result-share";

export function MatchStoryPanel({ match, result, teamName, timeZone, live }: {
  match: Match; result: Result; teamName: string; timeZone?: string; live: boolean;
}) {
  const auth = useAuth();
  const round = match.playoffRound ? playoffRounds[match.playoffRound] : "Full time";
  const decision = decisionLabel(result) ?? (
    result.basis === "forfeit" ? "Forfeit" : result.basis === "adjusted" ? "Official score" : ""
  );
  const matchDate = match.kickoff ? new Intl.DateTimeFormat("en-US", {
    dateStyle: "long", timeZone: timeZone ?? "America/New_York",
  }).format(new Date(match.kickoff)) : "";
  const card: ResultCard = {
    team: teamName,
    opponent: match.opponent,
    home: result.home,
    away: result.away,
    date: matchDate,
    round,
    decision,
  };

  return (
    <div className="match-story">
      {live && !auth.loading ? (
        <RecapAndMvp
          key={JSON.stringify([match.id, match.revision, auth.user?.id, auth.captainOf(match.seasonId), auth.member, auth.playerId])}
          matchId={match.id}
          member={auth.member}
          captain={auth.captainOf(match.seasonId)}
          card={card}
        />
      ) : (
        <ResultShare card={card} disabled={live} />
      )}
    </div>
  );
}

function RecapAndMvp({ matchId, member, captain, card }: {
  matchId: string; member: boolean; captain: boolean; card: ResultCard;
}) {
  const [story, setStory] = useState<MatchStory>();
  const [draft, setDraft] = useState<RecapDraft>();
  const [vote, setVote] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const awards = member ? story?.awards : undefined;
  const editor = captain ? story?.editor : undefined;
  const [leader, runnerUp] = awards?.tally ?? [];
  const pollWinner = awards?.pollStatus === "closed" && leader && leader.votes > (runnerUp?.votes ?? 0)
    ? leader.name
    : undefined;
  const mvp = awards?.captainPick?.name ?? pollWinner;

  useEffect(() => {
    let active = true;
    readMatchStory(matchId).then((loaded) => {
      if (!active) return;
      setStory(loaded);
      setVote(loaded.awards?.myVote ?? "");
    }, () => {
      if (active) setError("Could not load the match recap.");
    });
    return () => { active = false; };
  }, [matchId, attempt]);

  function edit() {
    if (!story) return;
    setError("");
    setNotice("");
    setDraft({
      recap: story.recap,
      pick: awards?.captainPick?.id ?? "",
      pollStatus: awards?.pollStatus ?? "off",
    });
  }

  function reload() {
    setError("");
    setNotice("");
    setDraft(undefined);
    setAttempt(attempt + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !draft || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await saveMatchStory(matchId, editor, draft);
      setStory(saved);
      setVote(saved.awards?.myVote ?? "");
      setDraft(undefined);
      setNotice("Match recap saved.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the match recap.");
    } finally {
      setBusy(false);
    }
  }

  async function submitVote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vote || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await castMatchMvpVote(matchId, vote);
      setStory(saved);
      setVote(saved.awards?.myVote ?? "");
      setNotice("Your vote was saved.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save your vote.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {story?.recap && !draft && (
        <section className="match-recap">
          <h3>Match recap</h3>
          <p>{story.recap}</p>
        </section>
      )}
      {awards && (awards.captainPick || awards.pollStatus !== "off") && !draft && (
        <section className="match-mvp">
          <h3><Trophy size={16} aria-hidden /> Match MVP <span>Team only</span></h3>
          {awards.captainPick && <p>Captain’s pick <strong>{awards.captainPick.name}</strong></p>}
          {awards.pollStatus === "open" && (
            awards.canVote ? (
              <form className="match-story-vote" onSubmit={submitVote}>
                <label className="form-field">
                  <span>Team MVP vote</span>
                  <select value={vote} disabled={busy} onChange={(event) => setVote(event.target.value)}>
                    <option value="">Choose a player</option>
                    {awards.candidates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <button type="submit" className="button secondary small" disabled={busy || !vote || vote === awards.myVote}>
                  {awards.myVote ? "Change vote" : "Cast vote"}
                </button>
                <p className="help-text">{awards.myVote ? "Vote saved. You can change it while the poll is open." : "One vote per player. Totals appear when voting closes."}</p>
              </form>
            ) : <p className="help-text">Voting is open to signed-in players eligible for this fixture.</p>
          )}
          {awards.pollStatus === "closed" && (
            <div className="match-mvp-results">
              <h4>Team vote results</h4>
              {awards.tally.length ? (
                <ul>
                  {awards.tally.map(({ id, name, votes }) => (
                    <li key={id}><strong>{name}</strong><span>{votes} {votes === 1 ? "vote" : "votes"}</span></li>
                  ))}
                </ul>
              ) : <p>No votes were cast.</p>}
            </div>
          )}
        </section>
      )}
      {editor && (draft ? (
        <form className="match-story-editor" onSubmit={save}>
          <h3>Edit recap{awards ? " & MVP" : ""}</h3>
          <label className="form-field">
            <span>Public recap</span>
            <textarea rows={4} maxLength={600} value={draft.recap} disabled={busy}
              onChange={(event) => setDraft({ ...draft, recap: event.target.value })} />
            <small className="help-text">This appears on the public Results page. Keep private player names out of the recap.</small>
          </label>
          {awards && (
            <div className="match-story-fields">
              <label className="form-field">
                <span>Captain’s pick · team only</span>
                <select value={draft.pick} disabled={busy} onChange={(event) => setDraft({ ...draft, pick: event.target.value })}>
                  <option value="">No pick</option>
                  {awards.candidates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <label className="form-field">
                <span>Team MVP poll</span>
                <select value={draft.pollStatus} disabled={busy} onChange={(event) => setDraft({ ...draft, pollStatus: event.target.value as RecapDraft["pollStatus"] })}>
                  <option value="off">Off</option>
                  <option value="open" disabled={!awards.candidates.length && awards.pollStatus !== "open"}>Open voting</option>
                  <option value="closed" disabled={awards.pollStatus === "off"}>Close and show totals</option>
                </select>
              </label>
              {!awards.candidates.length && <p className="help-text">Record player attendance to choose an MVP or open voting.</p>}
            </div>
          )}
          <div className="match-story-actions">
            <button type="submit" className="button small" disabled={busy}>Save recap{awards ? " & MVP" : ""}</button>
            <button type="button" className="button secondary small" disabled={busy} onClick={() => { setDraft(undefined); setError(""); }}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="match-story-actions">
          <button type="button" className="button secondary small" disabled={busy} onClick={edit}>
            <Pencil size={15} /> Edit recap{awards ? " & MVP" : ""}
          </button>
        </div>
      ))}
      {error && (
        <div className="match-story-actions" role="alert">
          <span>{error}</span>
          <button type="button" className="text-link" onClick={reload}>Reload recap</button>
        </div>
      )}
      {notice && <p className="help-text" role="status">{notice}</p>}
      <ResultShare card={{ ...card, mvp }} disabled={member && (!story || busy)} />
    </>
  );
}
