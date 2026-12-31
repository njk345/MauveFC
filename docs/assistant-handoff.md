# Mauve FC · Coding assistant handoff

**Checked 24 December 2026.** Read this alongside [the roadmap](multi-organization-roadmap.md) and [the backlog](../todo.md). The roadmap owns the phase list. This handoff records why choices were made, what actually shipped and how to avoid repeating mistakes.

**Update, 31 December 2026.** Much of the snapshot below has been overtaken:

- Roles and support for several clubs are live at `https://sundayclub.app`, and a second real club has started. See [the roadmap](multi-organization-roadmap.md) for what comes next.
- Live backups exist, and one was restored successfully into a separate database on 27 December. Keep them out of this repository, and take a fresh one before each live database change.
- Development now happens in Claude Code. The owner still publishes through Codex, so merging a pull request does not change the live site.
- LeagueApps permission is still unconfirmed.

**Scope on 24 December.** The owner had approved the design and asked for documentation only. Building was approved on 29 December.

[Owner preferences](#how-to-work-with-the-owner) · [Release procedure](#publishing-the-existing-site) · [Migrations and functions](#supabase-operations) · [Watch points](#failures-and-watch-points) · [Permissions and backups](#external-permission-and-backups) · [Open decisions](#why-the-sequence-matters-and-what-remains-open)

## Where the work stood on 24 December

| Surface | Verified at handoff |
| --- | --- |
| GitHub | Immediately before the handoff, the working branch `work` and remote `main` pointed to `446cdcb`. The GitHub and Sites checkouts were clean, with no stashes. That commit included the roadmap and preserved a concurrent personal edit to `todo.md`. |
| ChatGPT Sites | Existing public Site **Mauve FC — Club prototype**. Saved version **53** reported a successful deployment. Its separate source commit `edec3af` has the same Git tree as GitHub `a29b699`, the MVP result-card change. Only docs and the backlog changed on GitHub after that app commit. No republish needed for those edits. |
| Supabase | The existing **Mauve FC** project reported healthy. All 26 migration names and normalized SQL bodies matched. All four active Edge Function bundles matched local source files byte for byte. The hourly league job was enabled. Details below. |
| Work remaining | The earlier local baseline passed 153 tests and TypeScript. Those tests cover the current single-club app. Production baseline counts, isolated recovery, rollback rehearsal and the new access model remain outstanding. |

## How to work with the owner

**Express instructions and repeated feedback**

- Preserve a working flow when asked for a small tweak. Iterate visibly, especially on mobile. If a redesign lands badly, restore the last liked version before trying a smaller adjustment. Explain consequential privacy, identity and data-loss choices in chat before building. A request for a roadmap or an explanation stays in that scope.
- Favor tight spacing, aligned columns, clear labels, clean selectors and enough room between forms. Use real match information high on Home. Keep the mauve identity, avoid generic sports slogans, and leave out the cropped “beautiful game” image. Reserve celebration for real achievements.
- Keep the desktop Home grid. The stacked replacement was reverted. Completed seasons use the same desktop grid as current ones: record in the header, season outcome in the next-match spot, latest result below it and standings in the right column. On phones, keep the order record, season outcome, latest result, standings. Use the season’s actual team name with its original capitalization on banners and graphics.
- The pitch-only and stretched full-screen PNG experiments were superseded. Keep the restored framing, readable player spacing, movable positions and compact substitutes without “SUB” labels. Prefer native image sharing or saving with a usable fallback. Browsers cannot guarantee a direct Camera Roll write.
- Protect work in progress. Switching tabs or returning from another app must preserve a season form, player editor and formation. Explicit navigation can prompt about unsaved work. Losing authorization must still clear private state.
- The owner cares about GitHub attribution. Use their previously approved identity from the last known owner-authored GitHub commit, verified locally. Cloud Git defaults have reverted to a relay address. Never put an email in this document. A previous author-history rewrite caused local merge conflicts. Fetch first, preserve incoming work and use a normal fast-forward push. Avoid rewriting shared history.

**Engineering conventions inferred from the project.** There is no separate personal style guide. Read [AGENTS.md](../AGENTS.md) and the installed Next.js guide before coding. Match adjacent TypeScript and React, keep football rules in shared queries, put authorization and multi-table writes in Postgres, and preserve revision checks. Favor a focused diff with a regression test over unrelated formatting or new infrastructure. Use synthetic people in tests and screenshots. Report GitHub, database, functions and Sites status separately.

## Decisions that are easy to accidentally reverse

- **Privacy is checked where data is read.** A signed-in outsider has public access only. Members currently see the club’s private profiles and history. Public visitors get approved profiles and anonymous placeholders. A public profile never releases contacts, notes, availability or ballots. Keep private player data out of static HTML, page metadata, shared caches and public feeds. Captains control recorded stats and official drafts. Members can post suggestions and export sheets. A member sharing a result image with an MVP is a deliberate export. The public recap alone must not reveal the poll. Check free text for accidental disclosures.
- **Preserve the source of each number.** Team matches, goals and goal difference come from published results. Team assists come from player rows. Unknown differs from zero. RSVP, guest assignment and lineup position each mean something different from an appearance. Only the latest shared official lineup supplies position history. Team outcomes by position describe whole matches, not minutes or causality.
- **One result can affect several views differently.** Keep playoffs out of regular-season Home tallies and include them in Stats. Removing a fixture recomputes player totals and the closed-season finish. Keep removed feed fixtures recoverable and prevent sync from silently re-adding them. League standings remain the league’s table. Manual tables use their own rules. Season deletion retains directory players.
- **LeagueApps and calendars serve different jobs.** The authenticated team API and the calendar subscription did not meet the automatic scores and standings requirement. The current adapter reads schedule and standings widgets. The app generates its own outgoing subscription. Keep team selection and division matching separate, especially on multi-division program pages. Public reachability does not establish permission.

## Publishing the existing site

**Verified configuration.** GitHub, Sites source and Supabase are independent. A GitHub push alone does not publish. Production uses a Next.js static export on ChatGPT Sites with browser reads from live Supabase. Older references to Vercel describe an option. The Sites checkout and GitHub checkout are distinct repositories with different histories.

**Reproduction instructions.** The following uses the repository scripts and the current Sites workflow. I could verify the deployed source and result, but do not have a verbatim terminal transcript of each past upload. Another assistant needs authenticated Sites access to publish. The shell variables below stand for the installed Sites plugin root, existing project ID, verified checkout paths and reviewed release commit. Set them for the current environment. They are local conveniences, separate from the app’s settings.

1. **Choose the right release.** In the GitHub checkout, fetch and compare `HEAD` with `origin/main`. Review `git status --short --branch`, `git diff --check` and the release diff. Keep the existing Site identity from `.openai/hosting.json`. Use Sites `get_site` to confirm the title, audience and `current_live_url`. Preserve public access and the existing project. Do not create a replacement Site or switch to private deployment.
2. **Open the Sites source.** From the existing separate Sites checkout, call `create_source_repository_write_credential` for that project. Run the command below in a TTY. Send the result in the helper’s hidden, newline-terminated JSON input under `credential`. Omit `archivePath` when opening. Keep the complete opening result in memory and use the returned `checkout_path`. Never put credentials in arguments, files, Git remotes or logs.

   ```sh
   node "$SITES_PLUGIN_ROOT/scripts/site-workflow.mjs" --project-id "$SITE_PROJECT_ID"
   ```

3. **Reconcile the two trees.** Check for independent Sites changes before copying anything. At this handoff the GitHub checkout is `/workspace/MauveFC` and the Sites checkout is `/workspace/sites/mauve-fc-prototype`. Paths can change. For a clean, committed release, the following copies tracked files into the opened checkout without copying Git history or ignored files. Review deletions separately because an archive overlay leaves obsolete files in place. Preserve the target manifest and stop on an identity mismatch.

   ```sh
   git -C "${GITHUB_CHECKOUT:?}" archive "${RELEASE_COMMIT:?}" | tar -x -C "${SITE_CHECKOUT:?}"
   cd "$SITE_CHECKOUT"
   git status --short
   git diff --check
   ```

4. **Check build settings before compiling.** Use Sites `get_environment_variables` and the approved build environment. The GitHub workspace had an ignored `.env.production.local`. The separate Sites checkout did not. Supply the settings to the build process securely. Static browser settings are compiled into the bundle. Missing mode configuration can produce the demo. A successful build alone cannot prove that live reads work.

   | Purpose | Names only |
   | --- | --- |
   | Sites manifest | `project_id`, `static.directory` |
   | Public build inputs | `NEXT_PUBLIC_MAUVE_MODE`, `NEXT_PUBLIC_MAUVE_CLUB_ID`, `NEXT_PUBLIC_MAUVE_STATIC_HOST`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
   | Build controls | `MAUVE_STATIC_EXPORT` set by the preview script, optional `MAUVE_BUILD_DIR` |
   | Browser test target | `MAUVE_BASE_URL` |
   | Supabase Auth dashboard | Site URL, Redirect URLs, Allow new users to sign up, Confirm email, Magic Link |

5. **Build the actual export.** Use the lockfile and Node 24 where available. Install in a clean checkout or when dependencies change. Run from the release tree. Deploy any required backward-compatible backend changes before publishing a UI that depends on them.

   ```sh
   npm ci
   npm run typecheck
   npm test
   npm run build:preview
   test -s out/index.html
   python -m http.server 3000 --bind 127.0.0.1 --directory out
   ```

   The last command stays running for local QA. The preview script clears Next’s fetch cache before export. A plain `npm run build` with default settings produces a different deployment shape. Confirm the public club loads, including when opening a deep link directly. With the documented Python Playwright and Chromium setup, use a second terminal in the same checkout.

   ```sh
   export MAUVE_BASE_URL=http://127.0.0.1:3000
   python tests/hosted_public_browser.py
   python tests/team_browser.py
   python tests/workflow_focus_browser.py
   ```

   The first script reads the real public service. The others exercise roles with synthetic responses. Check the base URL and mocks of any additional script before running it. Test narrow phones and desktop. Spot-check real iPhone sharing when relevant, since the automated share APIs are mocked.

6. **Package, save and deploy.** Run the same Sites helper again from the opened checkout. Pass `credential`, the entire prior opening result as `source`, remaining `commands` as argument arrays and an absolute `archivePath` outside the checkout. Use an empty commands list if checks and export already succeeded with unchanged inputs. The helper handles the Sites source commit, push and archive. Verify the package contains the manifest and the configured `out/` assets, with no environment files or private data. Pass the returned `project_id`, **Sites** `commit_sha` and unchanged `archive` to `save_site_version`. Pass its saved version ID and the same project to `deploy_site_version`. Keep the existing audience.
7. **Verify and record.** Poll `get_deployment_status` for an in-progress deployment until terminal. Resume an existing deployment after an interruption. Confirm the live URL and saved version, then repeat the signed-out public smoke test with `MAUVE_BASE_URL` pointing to that URL. Check sign-in gating and the changed route. Record both commit IDs. An earlier Sites version can restore a compatible frontend only. Database and function rollbacks are separate.

## Supabase operations

### Why the first 17 versions differ

**Verified.** In the existing hosted project, `list_migrations` returned 26 rows. In a read-only query against `supabase_migrations.schema_migrations`, each had one stored statement. All names matched the repository in the same order. Comparing checksums of the SQL after trimming surrounding whitespace and trailing semicolons matched **26 of 26**. Versions 18–26 match exactly. This check establishes migration history equivalence, not the absence of later out-of-band schema changes.

Migration 27, `remove_season_player`, was applied on 25 December 2026 as version 20261225181819. Its filename and SQL checksum match the hosted record, and row counts were unchanged.

Migration 29, `separate_clubs`, was applied on 29 December 2026 as version 20261229191640. Its filename matches the hosted record, the resulting functions match the tested ones, and row counts were unchanged.

Migrations 30 and 31, `club_addresses_and_setup` and `staggered_leagueapps_hourly_refresh`, were applied the same day as versions 20261229205659 and 20261229205708. Filenames, functions, row counts and Mauve FC's public data were checked the same way.

**Best-supported explanation.** The hosted Supabase connector’s `apply_migration` accepts a project, a snake-case name and SQL. It generates a version when applied. The earlier local filenames kept their authoring prefixes, sometimes days before approval. The team-account deployment was interrupted and the confirmation expired. Later work aligned filenames to the returned hosted version, demonstrated by rename-only commits `bec439d` and `100edc5`. There is no complete call log to attribute every early timestamp to a specific attempt.

<details>
<summary>Verified mapping for the 17 differing versions</summary>

| Migration | Repository | Hosted |
| --- | --- | --- |
| club_workflow | 202611090001 | 20261109172051 |
| hosted_permissions_and_captain_invites | 202611090002 | 20261109172450 |
| leagueapps_sync | 20261110053440 | 20261110054303 |
| leagueapps_hourly_refresh | 20261110053441 | 20261110054334 |
| player_accounts_and_rsvps | 20261113162329 | 20261115195032 |
| lineup_suggestions_and_official_history | 20261115215504 | 20261115222412 |
| lineup_position_substitutes | 20261119193825 | 20261119194925 |
| hide_lineup_numbers | 20261119201750 | 20261119202207 |
| team_stats_visibility | 20261119222306 | 20261119223656 |
| match_guests_and_player_directory | 20261119231720 | 20261119234510 |
| playoff_rounds | 20261120230432 | 20261120232308 |
| season_completion_and_match_decisions | 20261121230543 | 20261121232422 |
| fixture_removal_and_feed_restore | 20261123040316 | 20261123042010 |
| member_player_profiles | 20261123053249 | 20261123054508 |
| player_contact_details | 20261123160441 | 20261123161632 |
| multi_season_management | 20261123233746 | 20261124234300 |
| seasonal_leagueapps_hourly_refresh | 20261123234135 | 20261124234426 |

</details>

**Do not replay those migrations.** A version-only diff can misidentify already-applied SQL as pending. Avoid a blind `supabase db push`, history repair, direct ledger edits or bulk renames. Tests reference specific filenames. Never apply the fictional seed to production.

### How to apply a new hosted migration

1. Use the existing Supabase project identified in [backend setup](backend-setup.md). Confirm the target with `get_project`, then inspect `list_migrations` and the relevant objects. Compare names, order and SQL when versions disagree. Use read-only `execute_sql` for inspection. Keep private rows out of logs.
2. Review a new SQL file under `supabase/migrations/`. Exercise it in isolation with the PGlite tests, synthetic Auth roles and staging. Check grants, row policies, privileged functions, stale writes and rollback. A staging restore must have outbound jobs disabled first.
3. For an authorized release, call the connected Supabase **`apply_migration`** once with `project_id`, the descriptive filename stem without its numeric prefix as `name`, and the complete file text as `query`. Complete the native confirmation if requested. A GitHub commit alone changes nothing in Supabase.
4. On timeout, cancellation or an expired approval, read the ledger and inspect affected objects before retrying. The earlier player-account attempt left empty tables, and the complete migration was designed to resume. Do not assume every future migration can do that.
5. Confirm the recorded version, SQL and intended behavior. Align the **new** filename and any test references with the hosted version, rerun tests and commit them together. Check advisors and test public, member, captain and revoked access. Preserve a record of the deployment separately from the Git push.

### Edge Functions

Use the Supabase **`deploy_edge_function`** tool for each changed function. Pass `project_id`, `name`, `entrypoint_path`, `files` with exact relative names and contents, `import_map_path` where shown, and `verify_jwt` per [config.toml](../supabase/config.toml). The table uses the file paths in the verified hosted bundles, relative to the bundle root. Local files live under `supabase/functions/`.

| Function and observed version | Entrypoint | Other files | Gateway and application checks |
| --- | --- | --- | --- |
| `player-invite` v7 | `index.ts` | `deno.json` as import map | JWT required. Check the caller’s captain access before privileged account work. |
| `season-import` v6 | `season-import/index.ts` | `season-import/deno.json` as import map and `_shared/leagueapps.ts` | JWT required. Captain authorization and allowed browser origin. |
| `leagueapps-sync` v3 | `leagueapps-sync/index.ts` | `leagueapps-sync/deno.json` as import map and `_shared/leagueapps.ts` | Gateway JWT off by design. Validate the single-use database job before any outbound fetch. |
| `season-calendar` v1 | `index.ts` | `calendar.ts`, no import map | Gateway JWT off for calendar subscribers. Read only the public schedule. |

The first and last rows use the contents of their respective function folders at the bundle root. Changing the shared adapter requires deploying **both** import and sync. Deployments replace the live function immediately. Confirm version, status and gateway policy with `list_edge_functions` and compare deployed files with `get_edge_function`. Smoke-test permitted and rejected requests without sending invitations, publishing a result or forcing an import as a side effect.

The server runtime settings are `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEYS` and `SUPABASE_SERVICE_ROLE_KEY`. Keep elevated credentials confined to the appropriate server functions. Never copy them into the web build.

## Failures and watch points

| Symptom | What happened or what to check |
| --- | --- |
| Login works, but invitations or imports fail | A Sites origin change previously broke these calls. Generated links use the address constant in `player-invite`, covered by `tests/player-invite-links.test.ts`. The source uses `https://sundayclub.app` and still accepts both earlier Sites origins. For a hostname change, get the new address serving the site first, then add it to the dashboard’s Redirect URLs, redeploy `season-import` and `player-invite`, and change the Site URL. Compare the deployed functions with source, because merging does not deploy them. Keep email verification enabled and open signup disabled for this rollout. Password and email-link access already exist. Custom SMTP was unnecessary for the default link flow. Actual dashboard template contents were not rechecked. |
| Invitations behave unexpectedly | `player-invite` asks Auth to email new players, using the hosted **Invite user** template and SMTP. If the email fails, the pending invite is cancelled. Existing accounts get no email. Nobody joins until they press **Join** in the site banner, and each club’s invitation is answered separately (`tests/separate-clubs.test.ts`). |
| Editors reset after switching windows | Fixed in `1d6cab5`. Auth refresh and team reads rebuilt the editor. Exercise `tests/workflow_focus_browser.py` after changing session or refresh logic. |
| “Withdrawn” result or inert review link | Fixed in `6a1ac3c`. A missing score proves only that no final is posted. Select the exact season and fixture, including navigation within an already-open editor. See `tests/league_result_review_browser.py`. |
| Wrong latest match or division | Sort same-day matches by kickoff. For missing or equal times use playoff progression when relevant, otherwise preserve source order. Keep multi-division and duplicate-name fixtures in the parser tests. |
| Refresh or rollback affects production | The job runs every five minutes and refreshes each season about hourly, for enabled, incomplete seasons. The dispatcher embeds the production worker URL. Disable cron and outbound callbacks before restoring elsewhere. Reconfigure destinations before enabling anything. A stale refresh must preserve the last good snapshot and captain changes. |
| Static build looks healthy but shows the wrong state | Check the build environment and actual live reads. Rebuild after public setting changes. A local demo, an old cached snapshot or a successful GitHub push can each look convincing without proving publication. |

## External permission and backups

**LeagueApps — permission unconfirmed.** I have no record of contacting LeagueApps or a league operator to request data rights, and no evidence of approval, an organizer-issued integration or a redistribution agreement. Targeted searches of connected sent mail found no matching outreach. Incoming mail coverage was incomplete. This cannot rule out a separate conversation by the owner. Earlier testing established technical access to widgets. The owner allowing internet access concerned this workspace. It did not grant provider rights. No messages were sent during this review.

Before expanding collection, review the current use against [LeagueApps terms](https://leagueapps.com/terms/) and [API access requirements](https://support.leagueapps.com/hc/en-us/articles/360039865553-Downloading-API-Keys). Confirm permitted automated access, historical data, refresh limits, caching and public display with the provider and an operator. Use manual records and recorded fixtures while unresolved.

**Production backups — none verified on 24 December. Backups and a test restore have since been done.** At that time I found no evidence that I made a live database dump or rehearsed a restore. No matching export surfaced in this workspace or the targeted Drive filename search. No backup-named database job or table surfaced. The connector does not expose managed backup inventory. I could verify the organization’s Free plan only. Dashboard recovery points, owner-held copies and any external backup process remain unknown.

The backend guide recommends managed backups and a restricted administrative `pg_dump` export. It records no completed backup. GitHub, Sites archives, seed data, migration history, per-match revisions and CSV exports cannot recreate the live database. [Supabase’s backup guidance](https://supabase.com/docs/guides/platform/backups) recommends off-site exports for free projects. Check the dashboard and owner-held inventory first. Before a production migration, establish a protected backup with documented scope and test an isolated restore. Account for Auth, private schemas and media separately. Database dumps alone do not include Storage objects. Keep every backup outside Git and Sites.

## Why the sequence matters and what remains open

- **Protect existing data first.** The club has real accounts, historical players and links people use. A clean-slate rebuild or a broad migration with no recovery rehearsal risks losing the very history the product is meant to preserve.
- **Prove permissions before scaling sign-up.** The initial idea of one private audience and one role per club failed the case of a captain on one team who only plays on another. Test that distinction with two clubs before opening registration. Team names can change, so they cannot serve as identity or permission boundaries.
- **Model personal play early.** Deferring it until public registration would bake a club-only identity model into access and stats. Automatic name or email matching could expose another affiliation. One private space and explicit links handle mixed participation. Promoting selected records later preserves private notes and prevents double counting.
- **Separate provider permission from product testing.** Start permission work early. A manual pilot can validate adoption without waiting for a provider deal. Delay another live adapter, paid plans and infrastructure splits until the pilot supplies evidence. Enhanced RSVP features were deliberately deferred.

**Still undecided** — the permitted LeagueApps channel and agreement, treatment of personal career history after access revocation, conflict resolution when personal and official stats disagree, optional stricter history sharing, backup retention and recovery targets, and pricing. The user approved the broad model. These details have no recorded final decision.

**Next.** Follow the [roadmap’s next checkpoint](multi-organization-roadmap.md#next-checkpoint). Prove permission changes in isolation, and ask the owner before changing the live database.
