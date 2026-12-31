# Product backlog

See the [approved multi-organization roadmap](docs/multi-organization-roadmap.md) for the full release order and [architecture](docs/architecture.md#next-milestones) for the design. Checked items are live.

## Upcoming work

- [ ] **0 · Protect Mauve FC.** Live backups and a test restore are done. Still open: ask LeagueApps for permission to import schedules and results.
- [x] **1A · Accounts and roles.** Password sign-in, explicit invitations, co-owners, ownership handoff and several captains per season. Signing in with a username instead of an email isn’t built.
- [x] **1B · Two clubs.** Clubs start by invitation at `sundayclub.app/club-name`, with a menu to switch between them. A second real club is trying it out. Several teams per club comes later.
- [ ] **1C · Personal tracking.** Add private My Teams, recurring free-agent teams, My Career and upcoming fixtures. Only I can see my linked history across clubs and personal seasons.
- [ ] **2 · Pilot with 5–10 clubs.** Start once the second club has used the site for a few matches. Add a way to delete a club first. Test setup, branding, captain collaboration, roster removal and season rollover.
- [ ] **3 · League integrations.** Support more sources through a common import workflow, with a file fallback and reliable refreshes.
- [ ] **4 · Self-service.** Open registration, handle personal team handoffs and add support tools.
- [ ] **5 · Scale.** Test busy match nights, large archives and recovery at tens of thousands of organizations.

## Existing product ideas

- in club directory, format player card info better (historical seasons, phone number, email, etc.)
- generally make website design (layout, stock text, spacing) less AI slop
- open password sign-up in Phase 4
- results from other teams' games in the league (no stats)
- Should be more obvious how to designate a final match as a playoff game (maybe prompt on last match of completed season home page, if not already a playoffs)
- in season builder, make the year selector a dropdown not the stupid up and down buttons
- what is the point of the team name and website link when building season from a LeagueApps link? it's confusing people will try to enter the full league link in the first page website box. And they will select team name from dropdown on next page so what's the point. Also, what is the league location text-box used for? It already grabs location / google maps from the website. 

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
