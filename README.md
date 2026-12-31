# Sunday Club and Mauve FC

Mobile-first websites for recreational soccer clubs, live at [sundayclub.app](https://sundayclub.app). Mauve FC is the first club, at [/mauve-fc](https://sundayclub.app/mauve-fc/). Built with Next.js App Router, React, TypeScript and Supabase.

- **Clubs.** People the operator invites can start a club with its own address, color, seasons and privacy setting. Members of several clubs switch between them. New clubs start private.
- **Roles.** Owners run the whole club, captains run the seasons they’re chosen for, and teammates see the seasons they play in. See [team accounts](docs/team-accounts.md).
- **What’s next.** See the [roadmap](docs/multi-organization-roadmap.md) and [to-do list](todo.md). The [architecture](docs/architecture.md) explains the design.

## Run locally

Requires Node.js 20.9+ (tested on Node 24).

```sh
npm ci
npm run dev
```

Open http://localhost:3000. `npm run build:preview` generates the static prototype in `out/`; serve it with `python -m http.server 3000 --directory out`.

## Explore the demo

Demo mode shows Mauve FC with made-up data. Other clubs need live mode.

- **Home:** compact club banner, next fixture, points and season record, illustrative standings snapshot, recent form, latest result, and top scorers. The standings are a fixed fictional matchday-six snapshot; the club record continues to reflect browser-local result edits.
- **Schedule:** upcoming/all filters, postponed fixture handling, match details, and `.ics` calendar downloads with New York display times.
- **Results:** win/draw/loss filters and individual result details.
- **Players:** searchable, position-filtered roster and twelve individual profiles.
- **Stats:** derived totals, a Recharts match-by-match goals chart, accessible chart table, and sortable player rankings.
- **Captain’s area:** three-step score → attendance/goals/assists → preview/publish workflow. Drafts and corrections persist in browser storage. Publishing updates every public view; saving a draft preserves the published result.

Use the header to switch between fictional Fall and Summer 2026 seasons. All fixtures, identities, venues, and statistics are sample content, not imported league data. The top-bar **Reset demo** action restores the initial dataset.

## Data and boundaries

The hosted site reads real clubs from Supabase. Local demo mode keeps the openly accessible sample workspace. Live mode has password and email-link sign-in, owner and captain authorization, persistent fixtures/roster, private drafts, and transactional result publishing. See [backend setup](docs/backend-setup.md) for provisioning and activation. Browser-local edits are not shared with other visitors or devices. Demo mode requires no Supabase configuration. Live mode requires the public project settings documented in the setup guide.

Sample data lives in `src/lib/sample-data.ts`. Shared queries in `src/features/stats/queries.ts` derive statistics only from published results. The editor distinguishes official/on-field scores, handles forfeits without inventing appearances, tracks capture completeness, and validates attribution. Publication and correction replace the full match result in a single state update; a local before/after edit history is retained for the demo.

Each season can import real fixtures, final scores and the full league standings
from its LeagueApps team. Public
LeagueApps schedule/results widgets supply all match data; calendar subscriptions
are not used. Updates run hourly with a protected captain refresh action. Captain
results, player details and fixture overrides survive imports; conflicting league
scores appear for review. See [the architecture](docs/architecture.md#leagueapps-integration)
for source verification and ownership rules. The default local mode still uses
fictional sample data. `npm run build` produces a server deployment and
`npm run build:preview` explicitly produces the static export used by Sites.

## Captain player stats

Open **Captain’s area → Player stats** (`/mauve-fc/captain/stats/`) to record attendance,
goals and assists for an existing result, including historical games. Choose a
season in the header and a game from the selector or match history. A played
checkbox records an appearance, including substitute appearances. Mark each
category partial or complete; an unrecorded assist remains unknown rather than
zero. Unchecked players count as absent only when attendance is complete.

For a missing historical game, use **Add a historical game**, enter its original
date in Fixtures, and record its final score in Results. The Results workflow
uses the same stats editor. Saved result drafts stay in Results until finished.
Stats corrections replace that game’s entries and use the existing transactional
result history and revision checks. The displayed score is retained; captain
records are protected from automatic league changes and conflicts are flagged.
Player privacy settings are preserved; the current private roster’s names and
individual stats are excluded from public pages and the public API.

The main **Stats** page (`/stats/`) shows all individual stats to signed-in team
members, with editing restricted to captains. Public visitors see approved public
players and grey anonymous placeholders for private players. Private identities,
shirt numbers and individual totals are omitted from the public stats response;
private players are excluded from public rankings. Team matches, goals, goal
difference and the goals chart use final match results only. The team assist
total sums recorded assists from all players, including private players. Missing
assist records remain unknown; coverage is shown alongside the totals.

The read-only `get_season_stats` API checks current club membership on every
request. Stats responses are discarded when the account or season changes.
Run `python tests/stats_view_browser.py` against the preview on port 3100 for
public/member/captain layouts, anonymization, totals and sign-out race checks.

Run `MAUVE_BASE_URL=http://127.0.0.1:3000 python tests/player_stats_browser.py`
against a served live-mode production export for isolated browser verification.
The test intercepts all service requests and makes no production writes.

## Guest substitutes and the player directory

Captains can use **Guest substitutes** in the match’s Player stats, Results or
Team & lineups screen. Search all known club players, including former season
roster players, or create a new private player and add them to this game. The
same person keeps their existing player ID across games and seasons. Matching
names are shown before creation; a genuinely different person with the same name
requires explicit confirmation and receives a distinct ID.

Guest assignment does not add season-roster membership, create an account, or
record an appearance. Check **Played** and enter stats separately. Registered
guests are eligible for that game’s starters, bench, positioned substitutes,
captain drafts, official lineups, member suggestions and image exports. Guests
contribute once to season player stats, with the normal profile-privacy rules.
Official team goals still come from match results; assists sum recorded players.

Season profiles cover the season chosen in the header. **Players → Club directory** is available to signed-in team members. It includes
current and past roster players and guests, with roster-season history, guest
assignments and recorded appearances. Existing roster players already share this
directory. Unused game assignments can be removed while keeping the person’s
record. Recorded appearances, current lineup references and published lineup
history protect used assignments from removal. Adding guests preserves unsaved
stats/formations and advances the captain’s own saved result-draft revision.

The **Players → Season profiles** view shows every roster player to signed-in
team members and captains, including private profiles. Search, position filters,
individual profile pages, season totals and appearance histories use the same
member access. Public visitors and signed-in nonmembers see only approved public
profiles. Members can switch to **Club directory** to browse all known players,
including former roster players and non-roster guests.

Private profile data is requested only by the Players/profile routes through
the read-only `get_member_player_profiles` API, which checks current club
membership on every request. It includes active published match stats and omits
captain drafts, account details and removed fixtures. Public club responses are
unchanged. Private page data is hidden immediately on identity/access changes;
pending responses cannot restore it after sign-out. Profiles recheck on focus
and every minute while visible.

Run `python tests/guests_browser.py` against the production preview on port 3100
for isolated guest creation/reuse, stats, lineups, exports, directory and privacy
checks. All service requests are intercepted; tests make no production writes.
`python tests/home_rsvp_browser.py` checks replying from Home by role and that a
played score cannot be published before kickoff.
`python tests/public_and_captain_views_browser.py` checks the result pop-up,
Players list with photos, and captain phone menu for each role.
`python tests/page_headings_browser.py` checks that every page has one plain title
with its slogan underneath, on phone and desktop.
`python tests/club_colors_browser.py` checks each club’s colors in the confetti, formation
and saved lineup image. It needs a host that answers unknown addresses with `404.html`.
`python tests/member_players_browser.py` checks private roster/profile access,
directory filters, public visibility, retries, sign-out races and revocation at
desktop and mobile widths using intercepted services.

## Playoffs

In **Captain’s area → Fixtures**, edit a game, check **Playoff match**, and
optionally choose Quarterfinals, Semifinals or Finals. Save the fixture to apply
the label to past or upcoming games. These captain-managed labels survive
LeagueApps refreshes and restoring league fixture details. Changing only the
playoff label leaves automatic schedule updates enabled.

Home’s record, points, match count, goal difference and form cover the regular
season only; league standings remain the imported LeagueApps standings.
Schedule and Results label every playoff game. Results and the main Stats page
include playoff results, appearances, goals and assists with the usual privacy
rules. Team goals still come from official results, and team assists from the
recorded player stats.

A published Finals win adds a trophy, a brief confetti burst in the club’s colors and
a league-champions banner on Home for that season. The burst replays when you switch
between championship seasons. Reduced-motion preferences keep the trophies
without animation. Correcting the result or removing the Finals designation
automatically removes the celebration when it no longer applies.

In the Results editor, **Decided in** distinguishes regulation time, overtime
and penalty shootouts. Overtime uses the final score including overtime goals
and can end in a draw. Penalties require the tied match score and a separate win
or loss; shootout kicks never enter team goals, player goals or goal difference.
Result labels, filters, form and Finals celebrations use the deciding outcome.
Drafts and later player-stat corrections preserve it.

Use **Captain’s area → Season → Season complete → Save season status** to close
the selected season. Home then displays the championship, playoff exit and round,
or final league placing when no playoffs are recorded. The league placing is
captured from verified standings when the season is completed and stays fixed
through later imports. Missing standings or unrecorded playoff results are
shown explicitly rather than guessed. Captains can reopen a season, and results
and player stats remain editable after completion.

Run `python tests/playoffs_browser.py` against the live-mode production preview
on port 3100 for captain editing, labels, totals, celebrations and mobile checks.
All service requests are intercepted; tests make no production writes.
`python tests/season_finish_browser.py` checks overtime/penalty editing, draft
restoration, publishing, completion, reopening and the Home finish at mobile and
desktop widths with intercepted services.

## Remove and restore fixtures

In **Captain’s area → Fixtures**, edit a game and choose **Remove fixture**.
Confirming removes it from Schedule, Results, Home records, season/player stats,
the goals chart and private match tools. Closed seasons fall back to the last
remaining published playoff result, or their saved league placing when no
playoffs remain. Home’s league standings continue to use LeagueApps unchanged.

Removed feed games appear in **Removed feed fixtures** for the selected season.
Hourly refreshes update their retained feed details without adding them back.
Choose **Add back** to restore the same game, its recorded result/player stats,
guests, lineups and RSVPs. Current result drafts survive visibility-only changes;
drafts made stale by real source changes still require review. A game no longer
listed by its source is labeled accordingly and can still be restored from the
retained record. Manual games have no feed-restore entry. Player identities stay
in the club directory independently of removed appearances.

Removal and restoration require current captain access and the expected match
revision. Other editors cannot write removed games, and public/member APIs omit
both removed matches and the private restore queue. Future importers can register
their provider key to use the same removal/restore workflow.

Run `python tests/fixture_removal_browser.py` against the production preview on
port 3100 for removal, cancel/error handling, feed refreshes, restoration, season
finishes, stats, unchanged standings and mobile layouts. Services are intercepted;
tests make no production writes.

## Add to home screen

Open `/mauve-fc/install/` from the footer or mobile menu. The Mauve FC icon launches the
Team area in a standalone window, with browser-specific instructions for iPhone,
iPad, Android and computers. Existing invited sign-in is required for private
team tools. Installation needs an internet connection and adds no offline cache
of roster, lineup or account data. See [installation details](docs/home-screen-installation.md).

## Checks

The private `/mauve-fc/team/` area adds roster-linked player accounts, match RSVPs and
captain-shared 7v7 lineups, member suggestions and local PNG formation export. `/mauve-fc/captain/access/` sends invitations,
account recovery, revocation and the captain’s own player link. Players set a
password after accepting an invitation. Invitations are emailed.
Public profile approval is independent of team membership. See
[the team workflow and deployment guide](docs/team-accounts.md).

```sh
npm test
npm run typecheck
npm run build
```

Domain, adapter and database tests cover sample consistency, drafts, corrections, forfeits, partial attribution, unknown assists, authorization, source failure, DST, rescheduling, repeat imports and protected captain data.

For browser checks, install Python Playwright and point `CHROMIUM_PATH` at Chromium, then run against a served production export:

```sh
CHROMIUM_PATH=/usr/bin/chromium python tests/browser_smoke.py
```

The browser smoke test exercises all public routes at desktop/mobile widths, calendar downloads, draft persistence, publishing, corrections, derived totals, roster filters, season switching, and demo reset. Screenshots are written to the ignored `artifacts/` directory.

## Visual assets

The club crest and jersey illustrations are original SVGs. Barlow Condensed and DM Sans are bundled locally under their SIL Open Font Licenses, included in `public/fonts/`.
