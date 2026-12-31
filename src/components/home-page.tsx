"use client";
import { clubName } from "@/lib/club-path";

import Link from "@/components/club-link";
import { orderMatches } from "@/features/matches/order";
import { isFinalsWin, regularSeasonMatches } from "@/features/matches/playoffs";
import { seasonSelectorLabel } from "@/features/seasons/details";
import { outcome, playerStats, publishedMatches, teamStats } from "@/features/stats/queries";
import { date } from "@/lib/format";
import { playerHref } from "@/lib/player-link";
import { positionGroupLabel } from "@/lib/player-positions";
import { Crest, OpponentBadge } from "./brand";
import { FixtureCard, FormBadge } from "./matches";
import { HomeStandings } from "./home-standings";
import { HomeSeasonFinish } from "./season-finish";
import { HomeSeasonField } from "./home-season-field";
import { ResultDecision } from "./result-decision";
import { PlayoffBadge } from "./playoff-celebration";
import { PlayoffPrompt } from "./playoff-prompt";
import { usePrototype } from "./prototype-provider";

export function HomePage() {
  const { matches, seasonId, seasons, players, live, league } = usePrototype();
  const season = seasons.find((entry) => entry.id === seasonId)!;
  const teamName = season.teamName || clubName();
  const fixtures = matches.filter((match) => match.seasonId === seasonId);
  const regular = regularSeasonMatches(fixtures);
  const latest = publishedMatches(fixtures, "newest-first")[0];
  const upcoming = season.completed
    ? []
    : orderMatches(fixtures).filter(
        (match) =>
          match.status === "scheduled" &&
          !match.result?.published &&
          (!live || !match.kickoff || Date.parse(match.kickoff) >= Date.now()),
      );
  const next = upcoming.find((match) => match.kickoff) ?? upcoming[0];
  const stats = teamStats(regular);
  const leaders = playerStats(regular, players.filter((player) => player.isPublic !== false))
    .filter((player) => player.goals > 0)
    .slice(0, 3);

  const latestResult = latest?.result && (
    <article className={`latest-match home-result-card${isFinalsWin(latest) ? " championship-result" : ""}`}>
      <div className="home-card-heading">
        <h2>Latest result</h2>
        <span>{date(latest.kickoff, "short", season.timeZone)}</span>
      </div>
      <div className="home-result-meta">
        <span>Matchday {latest.round}</span>
        <PlayoffBadge match={latest} />
      </div>
      <div className="latest-score">
        <span className="latest-team">
          <Crest small />
          <strong>{teamName}</strong>
        </span>
        <div className="big-score">{latest.result.home}<span>–</span>{latest.result.away}</div>
        <span className="latest-team opponent">
          <OpponentBadge small code={latest.opponentCode} color={latest.color} />
          <strong>{latest.opponent}</strong>
        </span>
      </div>
      <div className="home-result-actions">
        <FormBadge value={outcome(latest)} />
        <ResultDecision result={latest.result} />
        <Link className="text-link" href="/results/">All results</Link>
      </div>
      {season.completed && !latest.playoffRound && (
        <PlayoffPrompt key={latest.id} match={latest} />
      )}
    </article>
  );

  return (
    <>
      <section className="section home-dashboard" aria-labelledby="home-season-title">
        <div className="home-season-header">
          <div>
            <p className="home-season-label">{seasonSelectorLabel(season)}</p>
            <h1 id="home-season-title">{teamName}</h1>
          </div>
          <div className="home-record">
            <h2>Regular-season record</h2>
            <dl className="home-season-summary" aria-label="Current club record">
              {([
                ["Played", "P", stats.played],
                ["Won", "W", stats.wins],
                ["Drawn", "D", stats.draws],
                ["Lost", "L", stats.losses],
                ["Goal difference", "GD", stats.goalDifference > 0 ? `+${stats.goalDifference}` : stats.goalDifference],
                ["Points", "PTS", stats.points],
              ] as const).map(([label, short, value]) => (
                <div key={label}>
                  <dt><abbr title={label}>{short}</abbr></dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <div className={season.completed ? "home-match-grid home-match-grid-complete" : "home-match-grid"}>
          {season.completed ? (
            <>
              <HomeSeasonFinish season={season} matches={fixtures} />
              {latestResult}
            </>
          ) : next ? (
            <FixtureCard match={next} season={season} scheduleUrl={league?.scheduleUrl} />
          ) : latestResult || (
            <article className="home-empty-fixture">
              <h2>Next match</h2>
              <p>No upcoming fixtures are scheduled.</p>
              <Link className="text-link" href="/schedule/">Full schedule</Link>
            </article>
          )}
          <HomeStandings seasonId={seasonId} completed={publishedMatches(regular, "newest-first")} live={live} />
          {next && latestResult}
        </div>
      </section>
      {!season.completed && <HomeSeasonFinish season={season} matches={fixtures} />}
      <section className="section home-season-details" aria-label="Season details">
        {leaders.length > 0 && (
          <section className="home-scorers" aria-labelledby="home-scorers-heading">
            <div className="home-card-heading">
              <h2 id="home-scorers-heading">Top scorers</h2>
              <Link className="text-link" href="/stats/">All stats</Link>
            </div>
            <ul>
              {leaders.map((player) => (
                <li key={player.id}>
                  <Link href={playerHref(player.id)}>
                    <span className="home-scorer-number">{player.number}</span>
                    <span>
                      <strong>{player.name}</strong>
                      <small>{positionGroupLabel(player)}</small>
                    </span>
                    <span className="home-scorer-goals">
                      {player.goals} {player.goals === 1 ? "goal" : "goals"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <HomeSeasonField
          key={season.id}
          season={season}
          fixtures={fixtures}
          next={next}
          scheduleUrl={league?.scheduleUrl}
        />
      </section>
    </>
  );
}
