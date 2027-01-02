# Multi-organization roadmap

**Status, December 31, 2026.** Phases 1A and 1B are live. Sunday Club runs Mauve FC and a second real club that is trying it out, with owners, season captains and teammates in each. Backups and a test restore are done. LeagueApps permission from Phase 0 is still open. Phase 1C is the next large piece, and Phase 2 waits for a few matches of feedback from the second club. Sections for finished phases keep the original design, and note where the result differs.

One account should let a person own Mauve FC, captain one Penguins season, play in another and privately track a free-agent team. Start with adult recreational soccer. Keep one Next.js application and a shared Supabase Auth and Postgres backend initially.

## Three decisions that guide the plan

1. **Share club history and protect matchday access.** Organization members can explore the full archive, individual historical stats, leaderboards and player directory. Team tools and captain permissions depend on the selected season. Owners manage all seasons.
2. **Give each account one permanently private space.** **My Teams** can hold any number of unrelated or recurring teams and seasons. Only the account holder can open it. A future handoff can move selected records into a shared club.
3. **Keep player identities local.** Each club maintains its own player records and visibility choices. Only the account holder can see their explicitly linked records together in **My Career**. Names, contact details and provider IDs never establish a link.

## Release sequence

Phase 1 now includes season-specific roles, multiple owners and captains, and personal tracking. Invited users will try these features before general registration opens in Phase 4. Club counts describe test cohorts. Progress depends on the evidence in the last column.

| Phase | What changes | Evidence to move on |
| --- | --- | --- |
| 0 · Protect Mauve · mostly done | Preserve existing links, accounts and history. Review LeagueApps access in parallel | Isolated restore, matching baseline totals and a rehearsed rollback |
| 1A · Accounts and permissions · live | One login, explicit invitations, multiple owners and season-specific captains and players | Role changes, transfers and revocation work across overlapping seasons |
| 1B · Two organizations · live | Create clubs by invitation, switch between them, choose seasons, share history and control publication | The same user has different rights in two clubs and three seasons, including in stale tabs |
| 1C · Personal tracking · next | Private free-agent teams, manual and supported league imports, My Career and upcoming matches | Mixed club and personal records stay private and count each appearance once |
| 2 · 5–10 pilot clubs | Branding, guided setup, roster corrections and collaboration | Owners and captains independently reach a published result and return for another match |
| 3 · Repeatable imports | Supported LeagueApps sync, import review and a file fallback | Replay, outage, duplicate and provider-change tests pass |
| 4 · 50–500 clubs | Public registration, self-service onboarding, personal team handoffs and support tools | Onboarding, retention, cost and recovery targets hold under realistic load |
| 5 · Thousands to tens of thousands | Fast history, reliable updates at peak times and additional league connections | Measured capacity at peak load plus headroom, including an upstream outage |

## Phase 0 · Protect Mauve FC

- [x] Review the current club membership, invitation logic, permission checks and build-time club selection.
- [x] Establish the local baseline at `a29b699`. All 153 existing tests passed and the TypeScript check passed. These cover the current app only.
- [x] **Capture the production baseline.** Counts were recorded and compared around each live database change. The fuller comparison described here was not written up: record counts and representative checks for seasons, rosters, guests, regular-season records, playoff finishes, archived player totals, removed games, saved lineups and MVP results. Compare public, player and captain views separately. Keep private data out of the repository.
- [x] **Rehearse recovery in isolation.** A live backup was restored into a separate local database on December 27, 2026. Take a fresh one before each live database change. For a full staging rehearsal, use synthetic clubs in staging and verify a restricted backup restore separately. Disable outbound jobs, email and callbacks before exercising a restore. The current dispatcher embeds the production worker URL. Configure independent staging destinations before enabling them.
- [x] **Plan an additive migration.** Done for roles and clubs. Default teams wait for several teams per club. Retain Mauve’s club ID, accounts, player and fixture IDs, visibility choices, league mappings and existing links. Map its existing seasons to a default team. Review current memberships against rosters, guests and historical seasons so an appearance alone never grants private access.
- [ ] **Rehearse rollout and rollback.** The rollout is finished and old Mauve links forward. A rollback was not rehearsed. Compare old and new reads, check the existing weekly workflow on a phone and roll out per club. Keep the old Mauve route available. A rollback must preserve pilot writes and respect any intervening access revocations.

### League access in parallel

**Resolve access with LeagueApps early.** The current adapter reads public schedule and standings widgets. LeagueApps’ published terms restrict automated access, and its help center says generating either public or private API keys requires an organizer account. A team URL identifies the team. Provider authorization is a separate question. Review the existing refresh arrangement and confirm a permitted integration before expanding automated collection. [LeagueApps terms](https://leagueapps.com/terms/) · [API access](https://support.leagueapps.com/hc/en-us/articles/360039865553-Downloading-API-Keys)

Ask LeagueApps and one willing league operator about schedules, final scores, division standings, stable game IDs, historical seasons, correction signals, quotas, caching and redistribution on public club pages. Confirm which capabilities are available under the agreement. A league-approved connection could onboard many teams together. Pilot clubs can use the existing import or manual seasons from the start. Keep manual entry fully usable in case a provider limits or withdraws access.

## Phase 1A · Accounts and permissions

**Live since December 29, 2026.** [Team accounts](team-accounts.md#owners-captains-and-teammates) describes what was built. It differs from the design below in three ways:

- A place on a season’s roster, with an account, gives teammate access. There is no separate switch for each season.
- Anyone who captains a season can read contact details and private notes for the whole club, and edit them only for players in their own seasons.
- Sign-in uses email. Usernames are not built.

### One account, multiple organizations

| Concept | How it works |
| --- | --- |
| Account | Sign in with username or email and password. Keep existing password and email-link accounts, verification and recovery. Use the same login in every organization. |
| Organization | A standard club owns its brand, directory, seasons, settings and source connections. A personal organization belongs exclusively to one account. |
| Team | A recurring group within an organization. A team can change names, leagues or players and enter overlapping competitions. Hide the team selector when there is only one team. |
| Season | One team’s entry in one competition. Keep its historical name, format, time zone, roster, matches, standings, finish and access assignments together. |
| Membership | Connect an account to a club. Grant ownership across the club and assign captain or player access separately for each season. |
| Player | One local record per person in a standard club, shared across its teams, seasons and guest appearances. A player can have a history without an account. A member can manage a club without playing. |
| Account link | Explicitly connect a verified account to its own local player record. Each club keeps its own jersey number, profile, position preferences, visibility, contacts and notes. Only the account holder sees the combined career. |
| Source connection | Connect a season to an external competition and team. A league operator supplying data gains no membership or roster access. |

### Roles and permissions

Multiple people can own a club or captain the same season. An owner has captain rights in every current and future season. Evaluate everyone else’s permissions for the selected season, even across two seasons of the same team.

| Action | Owner | Captain | Player |
| --- | --- | --- | --- |
| Manage club settings, publication, ownership, billing and club deletion | Club-wide | — | — |
| Create or delete seasons and appoint captains | All seasons | — | — |
| Edit season settings, manage imports, rosters and player invitations | All seasons | Assigned seasons | — |
| Manage fixtures, stats, result drafts, official lineups and publication | All seasons | Assigned seasons | — |
| View private matchday information, suggest lineups and export team sheets | All seasons | Assigned seasons | Joined seasons |
| RSVP and vote for MVP | When eligible | When eligible | When eligible |
| Edit own linked profile and contact sharing | Yes | Yes | Yes |
| Browse club history, directory and historical player statistics | Yes | Yes | Yes |

**Ownership handoff.** The creator becomes the initial owner. Upgrade the existing Mauve captain to owner without requiring a new account. A Penguins founder could add Logan as co-owner, wait for acceptance, then step down while retaining separately assigned captain or player access. Prevent the last owner from leaving or losing ownership until another owner has accepted. Keep all club records intact.

**Season changes.** When creating a new season, let the owner explicitly carry forward captains and select returning players. Keep permission grants, roster status, guest assignments and actual attendance separate. Removing one grant must leave unrelated seasons and organizations intact.

### What a teammate can see

- **Across the club** — schedules, published results, standings, championships, team totals, all-time leaderboards, the historical directory and individual player statistics. A person who joins one season can explore that history even if they never played in the others.
- **Inside an authorized team season** — private roster tools, availability, shared lineups, suggestions, team exports and the MVP poll. Keep ballots private and enforce eligibility. Limit teammate contact fields to each player’s sharing choices. Restrict management notes, unshared drafts and administrative contact access to the authorized managers in scope. A shared player record must never expose another season’s private notes.
- **On the public site** — only published club content and approved profiles. Keep one visibility choice per player across that club’s seasons, independent in each club. Preserve anonymous placeholders for private players and public team totals. Only the player concerned and authorized managers may change that player’s visibility. Preserve the current publication rules for recaps and awards.

For example, a fall player can read a teammate’s spring appearance and goal totals. Opening that appearance must still respect spring permissions for lineup sheets, availability, contact details and voting.

A future owner setting could restrict historical player details to a member’s own teams. The initial member experience uses the shared club archive.

### Invitations and enforcement

- Accept one invitation explicitly. Show the club, inviter, role, team and season where applicable. Support existing accounts, expiry and revocation. Signing in or opening an invitation must leave every other invitation pending. Keep recovery credentials with the account holder and retire the single-club captain bootstrap for new clubs. [Current invite logic](../supabase/migrations/20261113162329_player_accounts_and_rsvps.sql) · [Invitation function](../supabase/functions/player-invite/index.ts)
- Derive the organization and applicable season from the saved resource. Check both in database policies and server functions, including privileged functions, guest assignments, uploads, imports and exports. Test direct requests as well as the interface. Recheck permission before a delayed save takes effect.
- Test one account with two pending invitations, identical names in different clubs and a captain role in only one of two overlapping seasons. Verify individual acceptance, eligibility, role removal, co-ownership and last-owner protection.

## Phase 1B · Two organizations in one app

**Live since December 29, 2026.** A second real club started on December 31, 2026, and a live check found its data separate from Mauve’s. Still to come: several teams per club, and a way to delete a club.

### Create and switch clubs

**Approved December 29, 2026.** Sunday Club at `sundayclub.app` is the shared home for every club. At first, only people the Sunday Club operator invites can start a club. Clubs begin as one team with many seasons. Support for several teams comes later, with its addresses reserved now. Build this after the move to `sundayclub.app` and the Phase 1A roles are both live.

Let an invited user create a club, reserve its address and become owner in one operation. Retrying should return the same club. Start new clubs privately until an owner publishes them. Preserve Mauve’s existing public site.

| Address | What opens |
| --- | --- |
| `sundayclub.app` | Front page. Signed-in members of one club go straight to it, and members of several choose one. |
| `sundayclub.app/login` | One sign-in for every club |
| `sundayclub.app/mauve-fc` | A club’s home page |
| `sundayclub.app/mauve-fc/players` | A page inside the club |
| `sundayclub.app/club-name/team-name` | One team in a club with several, added later |

Reserve existing page names so no club or team can take them. When a club changes its address, forward the old one and never give it to another club. Forward Mauve’s current root links, such as `/players` and `/results/?match=…`, to `/mauve-fc`.

Put the organization switcher above the season selector. Remember the last selection separately for each club. Show the current role for the selected season. Open direct links to a result, matchday, profile or invitation in the right club first. Keep legacy Mauve links, calendar event IDs and home-screen launches working. Give unknown clubs a clear unavailable page.

Mauve’s pages are built ahead, and every other club is looked up when its address opens. The install icon is still Mauve-specific. Use one shared set of static club pages with runtime lookup. On December 29, 2026 the live site was confirmed to return the exported `404.html` for any unknown address, so that page can look up the club and show its pages without a new publication or server code. Such an address still reports “not found” to link previews and search engines until the next publication builds its pages. Test fresh deep links, link previews, auth callbacks and cache invalidation before choosing hosting. Club creation should require zero deploys. [Current configuration](../src/lib/supabase/config.ts) · [Root layout](../src/app/layout.tsx) · [Install manifest](../public/manifest.webmanifest)

Scope client state and pending requests by account, club, team, season and effective role. Clear private data on switches, cancel obsolete reads and reject late responses. Bind saves to their original destination. Warn about unsaved edits on an explicit switch. Returning to a tab should preserve the current workflow.

Apply club publication rules to direct reads, statistics views, match recaps, image metadata, caches and calendar feeds. A private calendar needs its own revocable subscription link if offered.

Scheduled LeagueApps refreshes are spread out, and one switch pauses every import. Pausing keeps existing data and leaves manual entry available.

### Release order

1. Confirm the host can open club addresses that were not built. Done, see above.
2. Move Mauve FC to `/mauve-fc` and forward its old links. Its pages live in `src/app/[club]`, and the short files left at the old addresses only forward.
3. Take a fresh backup, then add club publication settings and explicit invitation acceptance with owner approval. Built in `20261229191640_separate_clubs.sql` and applied to the live project on December 29, 2026. Details are in [team accounts](team-accounts.md).
4. Add the front page, club switcher and club setup. Test with synthetic clubs. Built in `20261229205659_club_addresses_and_setup.sql` and `20261229205708_staggered_leagueapps_hourly_refresh.sql`, applied to the live project on December 29, 2026. Details are in [team accounts](team-accounts.md#starting-and-switching-clubs).
5. Invite one real club for several matches before inviting more. The club has started, and its feedback comes next.

### Two-club acceptance test

Use synthetic versions of Mauve and Penguins. Cover one manual season and one season imported from recorded examples. Run the same checks against the database, API and browser.

| Same account, different contexts | Expected outcome |
| --- | --- |
| Mauve owner | Manage every season, even when absent from the roster. Playing actions still require eligibility. |
| Penguins spring captain | Invite players, edit the roster, publish results and manage official lineups for spring. |
| Penguins fall player | See fall availability, suggest a lineup and RSVP when eligible. Spring captain privileges stop here. |
| Penguins summer, no assignment | Browse club history and player stats. Private team tools and captain actions remain inaccessible. |
| Penguins access revoked | Lose private Penguins reads and writes immediately. Mauve access and historical results remain intact. |
| Signed out or unrelated account | See only the intentionally published site. No private club data or account links appear. |

Repeat with stale tabs, a delayed write, swapped resource IDs, cached pages, direct calendar links and exports. Verify that switching seasons inside one club is as safe as switching between clubs.

## Phase 1C · My Teams and My Career

**Approved January 2, 2027.** My Career and upcoming matches come first, then My Teams. My Teams keeps the two levels below, one-off seasons and recurring teams, and works like a normal club season: league imports, roster, teammate stats, standings and formations. It leaves out invitations, RSVPs, MVP voting, lineup suggestions, captains, public pages and calendar links. Each private team is stored as its own hidden club with one member, which keeps player lists separate without a team layer.

### Private personal organizations

Give every account one permanently private **My Teams** space alongside its clubs. The account holder has full management tools there. Disable invitations, other administrators, public pages and public feeds. Tracking a real team privately grants no authority over that team.

| Scenario | What the user does | What carries over |
| --- | --- | --- |
| One-off free-agent season | Choose **Track privately**, enter fixtures manually or select a team from a supported league import. Track schedules, results, standings, formations, own stats and optional teammate stats. | Personal appearances and contributions feed My Career. The rest stay in the private space. |
| Recurring free-agent team | Choose **Add season to existing team**, enter the new name or league and select returning players. | Keep the team’s previous seasons, historical names and returning players together across roster changes. |
| Unrelated pickup team | Start another team within My Teams. | Keep separate player lists by default. Explicitly reuse a known personal record when appropriate. |
| Mix of official and personal teams | Switch contexts with the same account. | Only the account holder sees their combined history. Recording a teammate privately never updates that person’s account or any shared club. |

### Private career and account navigation

- Add **My Career**, **My Upcoming Matches**, **My Teams**, the club list, creation and invitation actions, and account settings to the account menu. Respect season permissions when showing upcoming matches.
- Build a private career dashboard from the account holder’s explicitly linked club records and own personal entries. Show appearances, goals, assists and win/draw/loss in matches actually played. Filter by organization, team, season, league and source. Distinguish official records from privately tracked entries.
- Keep appearances separate from RSVPs and formation assignments. Preserve unknown values. Reflect corrections, removals and restorations. Let the user resolve overlapping personal and official entries so each appearance counts once. Keep club totals based on club records.
- Test a player with different numbers, names and public visibility in two clubs, plus an unrelated player with the same name. Verify that no owner, captain, teammate or public visitor can discover the account links or read the combined career. Test an overlapping personal season and verify that private notes stay private.
- Extend the basic dashboard over time with trends by year, position frequency, awards, championships and past teammates. Keep those views private too.

## Phase 2 · Run a pilot with 5–10 clubs

Expand from the two-club test to independent owners and captains. Include a manual season, overlapping seasons and a club with years of prior results. Test multi-division imports with recorded examples before relying on them live. Observe the first run without coaching.

1. Create a club, choose a name, crest, colors and time zone, and preview its public page. Name and color are live, and the color now reaches the formation, confetti, charts and saved images. Crests are initials for now.
2. Set up a season, confirm the team and division, review the fixtures and bring over known players.
3. Have an owner appoint a co-captain. Have a captain invite a player, post a lineup, publish or correct a result and share the result card.
4. Return for the next fixture. Close one season and have the owner carry the team into a new one without rebuilding the directory.

**Design for two captains editing at once.** Result drafts are currently per editor. The formation draft is currently shared per match. Keep that formation draft shared during the pilot, show who last edited it and reject stale saves. Record an audit trail of publication, corrections, role changes, roster removals and imports. Offer a recovery path for contested ownership.

**Separate roster corrections, departures and access.** Removing a mistaken roster entry is live ([how it works](season-management.md)). It uses a preview of affected appearances, goals, assists, lineup assignments and awards. Removing a mistaken roster entry can clear its contributions and recompute totals while keeping the directory profile and other seasons. Also support a player leaving midseason with their played matches intact. Membership revocation is independent. Official team scores and feed standings follow their existing sources.

Measure time to first usable schedule, successful invitation acceptance, first published result, repeat matchday use, next-season retention and support minutes per club. A proposed early target is four of the first five captains reaching a usable season and inviting a teammate unaided, then three returning for a second match. Treat the sample as a usability signal.

## Phase 3 · Make league integrations replaceable

The existing importer already previews before saving, tracks external game IDs and protects captain changes. Reuse those rules. LeagueApps-specific URL checks, numeric IDs and requirements for both a schedule and standings currently appear in the importer, database and setup types. Move each provider’s assumptions to its own adapter. [Season workflow](season-management.md) · [LeagueApps parser](../supabase/functions/_shared/leagueapps.ts) · [Season import and sync](../supabase/migrations/20261123233746_multi_season_management.sql)

| Step | Responsibility |
| --- | --- |
| Connect | Recognize a supported link or file, establish authorized access, list competitions, divisions and teams, and declare the available data. Store credentials server-side with rotation and revocation. |
| Preview | Normalize provider data into fixtures, results and standings. Include source IDs, time zone, status, score basis, timestamps, completeness and warnings. Display ambiguous team choices. Show exactly what will change. |
| Apply | Validate club, season and source, then reconcile in one transaction. A repeated request must produce the same local records. Record origin, changes and conflicts. |
| Refresh | Schedule due work, accept supported change notifications, retry transient failures and retain the last good snapshot. Show captains freshness and a clear review action. |

**Allow partial providers.** A source may have fixtures only, results without standings, or no history. Model capabilities independently and choose one authority per category. Let captains complete missing information manually. Keep the calendar subscription as an output. Use a documented CSV template and test fixtures to prove the design can accept a second data shape before investing in another live integration.

**Preserve identity and corrections.** Scope external IDs by provider, source site, competition and connection. Accept opaque IDs. Keep stable local match IDs across reschedules and reconnects. Where stable IDs are absent, route uncertain matches to review. Test two clubs facing each other, duplicate imports, cross-division games, daylight saving changes, postponed games, score withdrawals and a switch of source midseason.

Keep captain-entered stats, playoff labels, manual corrections and removed-game decisions. A missing row alone never deletes a fixture. Feed standings stay independent of local corrections. Preserve the distinction between unknown and zero, and keep regular-season Home totals separate from playoff-inclusive Stats. Recheck the connection version before applying a delayed job so it cannot undo a disconnect or season deletion.

**Control work before opening sign-ups.** Replace the synchronized hourly dispatch with a due-time scheduler and durable queue. Spread jobs across time. Give interactive previews and captain refreshes priority within provider limits. Slow down quiet seasons and keep completed seasons on demand.

Suppose eight clubs in one division connect to the same competition. With permission to reuse the same standings response, fetch that table once per refresh window. Keep separate team schedules when the provider requires them. Key shared responses by provider, upstream site, competition, division, request parameters and authorized audience. Apply the data separately to each club. When one captain removes a match or disputes a score, the other seven clubs keep their own records.

Use bounded concurrency per provider and club, timeouts, backoff with jitter, a failed-job review queue and a provider pause switch. Keep adapter versions and sanitized test samples. Roll parser changes out to a few connections and compare results before widening. Test duplicate delivery and out-of-order completion. Supabase Queues is a reasonable first candidate to benchmark. [Current scheduler](../supabase/migrations/20261123234135_seasonal_leagueapps_hourly_refresh.sql) · [Current worker](../supabase/functions/leagueapps-sync/index.ts) · [Supabase Queues](https://supabase.com/docs/guides/queues)

## Phase 4 · Open self-service to 50–500 clubs

**Open registration.** Extend the pilot’s create, join and track privately flows to anyone with a verified account. Keep membership explicit. Improve branded invitation and recovery emails, delivery monitoring, resend limits and abuse protection. Offer preset themes with accessible color choices.

**Hand off selected personal history.** Let a user turn one tracked team into a shared club, transfer selected seasons to an existing club with the receiving owner’s agreement, or join an official team and reconcile overlapping records. Preview exactly what will be shared. Match seasons, players and fixtures explicitly, confirm the source for each duplicate appearance and preserve the private originals and notes. The personal organization itself always remains private.

**Prepare for support and paid plans.** Extend ownership handoff with export, cancellation and deletion controls. Define recovery windows and cleanup for jobs, storage, public links and cached pages. Distinguish account deletion from club deletion. Give support staff access to diagnostic metadata by default, with time-limited audited access for exceptional cases. Provide a way to report misleading public club claims.

Track paid options at the organization level so ownership can transfer. Test willingness to pay for supported sync, branding or advanced history after measuring repeat use. Keep privacy and data portability available to everyone. Measure cost per active club, connected season and import, including support, database time, traffic, email and storage. Treat collecting dues as a separate product decision.

## Phase 5 · Scale to tens of thousands of clubs

These hypothetical workloads define what to test. Start collecting baseline timings in the two-club pilot. Repeat at each release with more clubs and include a few unusually large archives.

| Assumption | Workload | Design implication |
| --- | --- | --- |
| 30,000 clubs × 20 seasons × 12 matches | 7.2 million matches | Fetch one selected season, with paged history and indexed lookups. |
| 14 recorded players per match | 100.8 million player-match rows | Aggregate in Postgres. Benchmark career and comparison queries against realistic histories. |
| 30,000 connected active seasons refreshed hourly | 720,000 jobs/day and 21.6 million run records over 30 days | Budget for job history, indexes and cleanup. Store changes efficiently and expire operational detail. |
| Two upstream pages per refresh as today | 1.44 million requests/day before retries or reuse | The current scheduler spreads due seasons across each hour. Keep spreading work and respect upstream quotas. |
| 3,000 visible Team tabs making two refresh reads per minute | 100 reads/second on average before auth, navigation and focus bursts | Replace repeated whole-club loads with small match-level reads and change checks. |

### Performance priorities

1. **Bound the first page.** Home needs a small club header, season list, record, standings and adjacent fixtures. Team needs the chosen match, its eligible players and relevant posts. The season calendar should fetch only the selected season’s public fixtures. Page directory searches, lineup history and past results. [Current reads](../src/lib/supabase/repository.ts) · [Team refresh](../src/components/team-page.tsx) · [Calendar](../supabase/functions/season-calendar/index.ts)
2. **Keep historical stats correct.** Start from the existing server-side archive query. Measure query plans and add indexes for the expensive access patterns. If needed, maintain per-season summaries that can be rebuilt from published matches. Reconcile after corrections, removal, restoration, privacy changes and deletion. Apply visibility at read time.
3. **Keep heavy work away from matchday.** Cache publication-safe data by club and season, invalidate on edits and privacy changes, and keep authenticated responses out of shared caches. Move private portrait bytes from Postgres to access-controlled object storage as volume grows. Isolate backfills and exports from interactive traffic.
4. **Measure before splitting infrastructure.** Track pool saturation, slow queries, lock waits, queue age, provider errors, stale seasons, storage and outbound traffic. Add read replicas for sustained read pressure, partition high-volume history when maintenance requires it and separate worker capacity when queues compete with live traffic. Consider splitting databases by club only after measuring a concrete constraint.

### Proposed launch checks

- Test peak kickoff and final-whistle bursts, a provider outage, retries after recovery, and one club importing a large archive. Start with a target of 95% of routine Home and matchday API reads under 500 ms and saves under one second at the intended peak. Measure phone page loads separately.
- For an hourly connection, target 95% of active seasons refreshed within 90 minutes when the source is available. Track all stale seasons separately so a provider outage stays visible. Alerts should identify the provider, affected clubs and oldest pending job.
- Test backups and recovery at growing data volumes. Agree a maximum acceptable data loss and recovery time before accepting paid clubs. Rehearse restoring one club from an isolated backup without rolling back anyone else. Check both database records and media.
- Advance only after tests show no cross-club disclosure, duplicate imports or silent overwrites. Run load tests against simulated providers and synthetic teams.

## Where the existing backlog fits

| Existing priority | Recommendation |
| --- | --- |
| Season imports, archive and career stats, personalization, matchday, recaps, MVP and exports | Carry the working flows into every pilot. Keep automated recap writing optional. |
| Home, field map, calendar, directory and copy polish | The map and season subscription already exist. Verify club branding, time zones, mobile layout and long histories during the pilot. |
| Multiple captains, password setup, friendlier invitations, roster removal and custom themes | Establish accounts and roles in 1A, improve invitation copy and roster workflows in the pilot, and expand delivery tools and themes in Phase 4. |
| Match notifications | Start with opted-in changes to time, venue and cancellation after sync is reliable. Deduplicate alerts and suppress historical backfills. Enhanced RSVP workflows stay deferred. |
| Team messaging, AI themes, additional sports and league administration | Revisit with pilot evidence. Establish demand and support costs before expanding the product. |

## Next checkpoint

Ask LeagueApps for permission, and collect the second club’s feedback over a few matches. Then build Phase 1C, and add club deletion before inviting 5–10 clubs.
