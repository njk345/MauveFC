# Product backlog

See the [approved multi-organization roadmap](docs/multi-organization-roadmap.md) for the full release order and [architecture](docs/architecture.md#next-milestones) for the design. These are planning notes. Only the initial local baseline checks have run.

## Upcoming work

- [ ] **0 · Protect Mauve FC.** Capture production totals, rehearse staging recovery and rollback, and review LeagueApps access.
- [ ] **1A · Accounts and roles.** Keep existing accounts. Add username or email sign-in with password, explicit invitations, co-owners, ownership handoff and multiple captains per season.
- [ ] **1B · Two clubs.** Create clubs by invitation at `sundayclub.app/club-name` and switch between clubs and seasons. Several teams per club comes later. Share club history and directory access while keeping matchday tools private to each season.
- [ ] **1C · Personal tracking.** Add private My Teams, recurring free-agent teams, My Career and upcoming fixtures. Only I can see my linked history across clubs and personal seasons.
- [ ] **2 · Pilot with 5–10 clubs.** Test setup, branding, captain collaboration, roster removal and season rollover.
- [ ] **3 · League integrations.** Support more sources through a common import workflow, with a file fallback and reliable refreshes.
- [ ] **4 · Self-service.** Open registration, handle personal team handoffs and add support tools.
- [ ] **5 · Scale.** Test busy match nights, large archives and recovery at tens of thousands of organizations.

## Existing product ideas

- in club directory, format player card info better (historical seasons, phone number, email, etc.)
- generally make website design (layout, stock text, spacing) less AI slop
- open password sign-up in Phase 4 and preserve my existing captain account as Mauve’s first owner in Phase 1A
- results from other teams' games in the league (no stats)
- get rid of "All seasons" option in Players tab? redundant with club directory
- Show confetti every time for champs season, even when navigating between two seasons where both champions (replay it)


## Later ideas

- Match notifications
- Team messaging
- Organization custom color themes and appearance (maybe AI / vibe enabled?)
- playoff probabilities / playoff scenarios / path to playoffs for any team (ala new york times)
- link to league's rules or chatbot to query league's rules

## Just for my club usage

- add all past determined goals (help from Muse bot)
- add directory of all subs
- add past team sheets
- make sure player notes are appropriate for other captains to see, since now visible to all captains/owners
