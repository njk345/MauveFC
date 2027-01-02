# Private team accounts and availability

The public club pages and private team workspace use separate projections.
Signing in is not sufficient for team access: the verified Auth identity must
have a club membership. A player account links to exactly one roster profile in
that club.

## Owners, captains and teammates

| Role | How someone gets it | What it covers |
| --- | --- | --- |
| Owner | Invited by an owner, then accepts on the site | Every season, plus adding and deleting seasons, LeagueApps imports, choosing captains and owners, and removing access |
| Captain | Chosen by an owner in **Captain → Season → Captains**; needs an account | Fixtures, results, stats, lineups, roster and invitations in the seasons they captain |
| Teammate | An account linked to a player on that season's roster | RSVPs, availability, shared lineups and suggestions in that season |

- A person can captain one season and only play in another. In a season they do
  not captain, captain tools explain this and link to the seasons they do.
- Someone assigned as a guest sees the matchday data for that game only.
- Any captain can read contact emails, phones and relationship notes for the
  whole club. They can edit them only for players in seasons they captain.
- The club always keeps at least one owner. An owner steps down, or removes
  another owner, in **Captain → Player accounts**.
- A new season can bring last season's captains forward; the owner picks which.
- Role changes are recorded in `private.role_changes`, which no client can read.

The database enforces this in `20261229173622_club_roles.sql`.
It was applied to the live project on December 29, 2026. The recorded copy also
ends with a one-time check that the resulting functions matched the tested ones.
`private.can_manage_season` and `private.can_manage_match` guard season work and
`private.can_view_match` guards matchday reads. **`public.is_captain(club)` now
means owner**, so a function not moved to a season check refuses captains.
`get_team_access` still reports owners as `role: 'captain'` for sites published
before this change; new code reads `owner`, `captainSeasonIds` and `teamSeasonIds`.

## Captain workflow

1. Open **Captain → Player accounts**, choose a roster entry and enter that
   person’s email. **Send invitation** emails them a sign-up link. Someone who
   already has an account gets no email; share the sign-in page with them.
2. A new player opens the email, presses **Continue** and chooses a password.
   Everyone then sees who invited them, to which club and as which player, and
   presses **Join** or **Decline**. Signing in alone joins nothing. Subsequent visits use email and password. Emailed links and code
   entry remain under **Other ways to sign in**; the default Supabase mailer only
   delivers those to addresses in the Supabase organization.
3. An owner ticks **This is me** while adding themselves in **Captain → Roster**,
   or later uses **Link my profile** in **Player accounts**, to connect their own account to their
   roster entry, so they can RSVP without creating a second account.
4. Anyone signed in can use **Password** in the team or captain area to set or
   change their own password. **Forgot password?** on the sign-in page emails a
   reset link.
5. To remove access, an owner revokes the player’s membership. Their roster profile, match
   statistics and historical RSVPs remain. Pending invitations are cancelled.

Email addresses and account status are captain-only. Sign-up links go
only to the invited address, so opening one proves the address is theirs. Captains
never receive a link that signs someone in. Token hashes travel in the link’s
fragment rather than request URLs, and previewing the link does not consume it.

The `player-invite` Edge Function verifies the user JWT and that the caller
captains a season with that player before asking Auth to email the invitation. Its elevated credential comes only from
the function environment. People with an existing account sign in normally or reset their own password. `get_team_access` lists pending invites for the
signed-in, verified email across clubs. `answer_player_invite` accepts or declines
one, before expiry, and it is consumed once. User-editable metadata has
no role in authorization. Captain roles are preserved when linking a profile.

Pending membership invitations expire after seven days. The generated Auth link
can expire sooner according to the project’s Auth settings; create a fresh link
if needed. Public sign-ups remain disabled. This flow does not require SMTP.

### Email wording

Invitation, sign-in and reset emails are branded Sunday Club and name the team. Their source
is `supabase/templates/invite.html`, `supabase/templates/sign-in.html` and `supabase/templates/reset-password.html`.
Copy changes by hand into the hosted **Invite user**, **Magic Link** and **Reset Password**
templates. Their links open `/login/` directly, so a site that accepts
`type=email` links must be published before the sign-in template is pasted in.

## Private and published clubs

`clubs.published` controls whether visitors can read a club. Mauve FC is
published. **New clubs start private**: visitors and other clubs get "Club not
found" from every public read, exactly as for a club that does not exist, while
members read as usual. `private.can_read_club` holds the rule. There is no switch
in the app yet. The static site embeds a public snapshot, so making a published
club private also needs a new publish.

This and the invitation change are in `20261229191640_separate_clubs.sql`.

## Starting and switching clubs

- `sundayclub.app` is the front page. A signed-in member of one club goes
  straight to it; with several, they choose. **All clubs** in the club menu
  opens the list again (`/?clubs`).
- Only people the site operator invites can start a club. The operator sends
  those invitations, and pauses or resumes every LeagueApps import, under
  **Your clubs → Run Sunday Club**. Operators are rows in
  `private.site_operators`; the migration adds the existing owners once.
- An invitation covers one club. The new club starts private and its creator is
  its owner. Owners change the name, link, color and visibility in
  **Captain → Club**.
- `private.club_slugs` keeps every link a club has used. Old ones forward, and
  no other club can take them. Page names such as `login` and `new` are reserved
  in both `private.claim_club_slug` and `src/lib/club-path.ts`; add any new
  top-level page to both.
- Only `/mauve-fc` pages are built ahead of time. For any other club the host
  answers with `404.html`, and `src/components/club-pages.tsx` finds the club and
  shows the right page. Clubs that are private or don't exist get the same
  message. Link previews for those clubs show Sunday Club, not the club's name.
- LeagueApps refreshes run every five minutes, at most two teams at a time, and
  each team about once an hour.

`tests/club-setup.test.ts` covers the database rules and
`tests/club_setup_browser.py` the screens. The browser test needs a server that
answers unknown addresses with `out/404.html`.

## Player details and finding subs

Captains can edit optional contact email, phone, a private “how we know this
player” note, and multiple preferred positions in **Captain → Roster**. For
historical players and guests, use **Players → Club directory → Edit player
details**; this updates their existing club record without adding them to the
selected season's roster. Directory filters combine player history with
preferred position; captains can also search contact details and their notes.
Unrecorded preferences stay unknown rather than defaulting to a primary position.

An invitation automatically saves its required email on the player record and
preserves other details. The invitation form prefills the account/invitation
email when one exists, otherwise the saved contact email. Existing verified
player-account links and pending invitations are backfilled on installation.
Access revocation does not erase the historical player or their contacts.

Relationship notes are captain-only. Contact email and phone are available to
the player and captain, and can be shared with teammates by the player.
Preferred positions are visible to signed-in team members in the directory and profiles.
These fields are excluded from public responses and image exports. Player details are stored in `private.player_details`
with a stable player/club key; server-side role checks protect every write and
contact projection. Concurrent changes require reloading instead of silently
overwriting another edit. Contact email edits do not update Auth credentials.

Members can edit their own profile as described below. The contact email is
independent of the verified sign-in email. Relationship notes remain captain-only
in the current app.

## My profile

Signed-in members with a linked player record can open **My profile** from
Players or Team. They can edit their photo, bio, hometown, preferred positions,
contact email, phone and public visibility. The captain can also change
visibility from the roster or directory editor. One setting on the club player
record applies to the profile, appearances and individual stats across all seasons.
Public pages load player details from Supabase with the current setting.
Portraits are visible to signed-in teammates. Email and phone appear on the
private profile only when the owner explicitly shares each field. If a captain
or a new invitation changes a shared value, sharing resets for that field.
Captains can still read contact details and relationship notes in the directory.
Contact email changes never change the account's sign-in email.

The browser crops uploaded images to a square JPEG and strips metadata during
encoding. Photo and shared contact data are loaded individually through a
member-authorized RPC. The owner's read and write RPCs resolve the player from
the signed-in club membership. Saving checks the current profile version so a
concurrent captain or member edit cannot silently overwrite changes.

## My Career

`sundayclub.app/me` adds up one person's matches, goals, assists and results
across every club they belong to, and lists their upcoming matches. Only that
person can open it. It's linked from the Team page, the club menu, the phone
menu and the footer.

- `get_my_career()` takes no arguments. It starts from the signed-in account's
  memberships and counts only the player linked to each one, never a matching
  name or email. Season numbers follow the same rules as the club's Stats page.
- Results count only for published matches the person played in. RSVPs and
  lineups don't count as appearances.
- An owner without a linked player sees a prompt to link one. Leaving a club
  takes its seasons out of My Career, and the club keeps its own records.

Built in `20270102213000_my_career.sql`. Apply it before publishing the page.
`tests/my-career.test.ts` covers the numbers and privacy, and
`tests/my_career_browser.py` the screens.

## Matches and lineups

The Team tab opens the **Matchday hub**, with the next scheduled fixture
selected when available. Each match has a direct link, kickoff details in its
season time zone, the member’s RSVP, and availability and lineups. Captains can
open **Result & player stats** after kickoff or once a result exists. They can
review the LeagueApps score and publish the match report from the hub. The
latest published official lineup can prefill starters in the attendance
checklist. Captains confirm who played, including substitutes, before
publishing. Saving a draft keeps it private.

The private roster links directly to career profiles. Captains can set a
primary position group and one distinct optional second group in the roster,
directory, and new guest forms. Both groups appear on approved profiles and
match the Players position filter.

**Customize position roles** uses the detailed preference list, with the
goalkeeper slot fixed. Each slot's role applies to its starter and assigned
subs and appears on the exported team sheet. The private
`latest_official_lineup_positions` view exposes one assignment per player and
match from the current shared official sheet, including legacy sheets with
default roles. Unsharing clears the current assignments. Attendance, general
bench places, drafts and member suggestions do not supply a position.

**Position breakdown** on member-visible player profiles charts these
assignments by role and season, distinguishing starters from position subs.
The selected role shows recorded goals and assists, the team's win/draw/loss
record, and goal difference per match. These use published whole-match
results, including playoffs and excluding forfeits. Scheduled assignments
count toward lineup frequency. Missing individual stat records are shown
separately from recorded zeroes.

Players can change only their own **In / Maybe / Out** response for a scheduled,
future fixture on their season roster. A kickoff change marks existing replies
as needing confirmation. Cancelled, completed and past fixtures are closed.
RSVPs and lineup selections never create appearances, goals or assists.

Captains can assign non-roster guest substitutes to individual games from the
match’s stats editor or Team & lineups. Guests use the same club player directory
as roster players, so former teammates keep their existing identity and history.
Only assigned games accept their stats and lineup selections. New guest profiles
are private and create no team account; guest assignment itself records no RSVP
or appearance. Members can use assigned guests in lineup suggestions and exports.
Players → Club directory lists all known club players for signed-in members.

New lineup sheets start at the season's playing format, or 7v7 when a format
is unavailable. The captain can edit that default in **Captain → Season →
Playing format**. Any member can choose **Players per side** when building a
lineup, from 3v3 to 11v11. Reducing the size moves extra starters to the bench.
Saved sheets keep their formation and size when the season format changes.

Drafts are captain-only. Saving changes as a draft preserves the previous
shared lineup; sharing replaces it atomically. Duplicate and ineligible
players are rejected, and all starter slots must be filled before sharing. Revision
checks reject stale edits. Each official publication is retained as a selectable version,
with the latest official version shown by default. Unsharing removes all official
versions for that match from the team area and keeps the captain draft.

Separate **Official lineups** and **Team suggestions** selectors browse posted
versions for the selected match. Any member can create a lineup from a selected
version (or start empty), then post a complete suggestion. Suggestions
never overwrite the captain's official lineup or draft. An author can remove their
own suggestion; captains can remove any suggestion. Author labels use roster names,
never account emails. Only captains can save and reopen an unposted draft. Member
work stays in memory until posted; it is not stored in localStorage.

Position substitutes can be assigned from each selected bench player's **Position
on sheet** selector. Choose a role to place their name below that starter, or keep
**General substitutes** to leave them off the pitch. All selected substitutes also
remain in the list below the diagram. Multiple subs can share a position; pitch
rows and the PNG export grow to fit their names. Changing formations preserves
assignments for matching roles and returns removed roles to the general bench.
Promoting or removing a substitute clears their old assignment.

While editing, drag a role handle on the pitch or focus it and use the arrow
keys to move the starter and their position substitutes. Moves carry through
to drafts, official lineups, suggestions and PNGs. **Reset positions** or a
different formation restores the preset layout. Moving a box keeps its
assigned position role for player stats.

**First names only on team sheet** shortens starter and substitute names in the
pitch, bench list and PNG. Shirt numbers remain visible to distinguish teammates
with the same first name. In the editor, this preference is saved with the draft
or post. When viewing a posted sheet, anyone can change their local display/export
without editing the saved lineup or roster names. Existing lineups default to
full names and a general bench. These display options do not publish player data.

**Hide jersey numbers** removes the starter number blocks and all substitute
number labels from the team sheet and PNG. Starter names move into the lime main
boxes, with position substitutes directly below. The option follows the same
saved-versus-local-view behavior as the first-name setting. Existing sheets keep
showing numbers until the option is selected; roster numbers are unchanged.

**Save image** prepares the current PNG in the signed-in browser as lineup changes
settle, so the click can open native save controls immediately. The PNG includes
match details, the formation and the substitute list. On supporting
phones it opens a file-only image share sheet; on iPhone/iPad choose **Save Image**
to add it to Photos. Android destinations depend on installed photo apps. No
Downloads-folder step is required for this mobile flow.

On supporting desktop browsers, Save image opens a location picker starting in
Pictures. On other browsers it opens the image preview for right-click → Save
Image As, or touch-and-hold on mobile. A website cannot silently write into the
camera roll or a desktop Photos library: the device controls its save actions.
**Preview image** is always available; Download PNG remains an optional fallback.
Cancelling native save/share is quiet and never starts a download. If a native
operation fails, the same image is shown in the preview for manual saving.

The image includes the current formation, names/numbers and substitutes, including
incomplete or unposted formations. The prepared file and object URL stay only in
browser memory, regenerate when the sheet changes, and are cleared on unmount or
sign-out. Saving never posts a lineup, sends notifications or uploads player data.

Backend: `private.lineup_posts` holds immutable official/suggested snapshots with
RLS enabled and all direct client table access revoked. Three narrowly granted
invoker RPCs delegate to membership-checked private functions. Captain-only official
publishing retains the existing server-side authorization and revision checks.
The official-publication trigger never records private draft edits. The additive
migration preserves any currently shared official lineup as its first snapshot.
The `lineup_position_substitutes` migration validates the optional `benchPositions`
and `firstNamesOnly` fields for captain and suggestion writes; suggestion
projections retain both fields. No existing lineup records are rewritten.

The team area refreshes on focus and periodically while visible. Signing out or
losing membership clears the private workspace. Private data is never embedded
in the static export or written to demo browser storage.

## Deployment

Apply the complete `20261113162329_player_accounts_and_rsvps.sql` migration with
the supported Supabase migration mechanism. It includes tables, scoped functions,
explicit execute grants and RLS. Its schema setup can resume safely from the
empty tables created during the interrupted deployment. Do not manually insert
records into the Supabase migration ledger.

Deploy `supabase/functions/player-invite/index.ts` with its `deno.json`, keeping
`verify_jwt = true`. Then build and publish the existing Site. Preserve its audience:
Sites access is a separate outer gate from Supabase membership. The owner approved
public access on November 15, 2026, so teammates can reach the club pages and
sign-in without the owner-only Sites gate. The private roster, RSVPs and lineups
still require invited Supabase membership; captain tools still require captain
authorization.

`npm test` executes the migration in PGlite with simulated Auth roles. The
`tests/team_browser.py` contract test intercepts all service calls and uses a
synthetic roster and future fixture. It covers explicit invite acceptance,
password setup/login, private roster access, RSVP changes/reconfirmation, lineup
drafts/sharing, private invite creation, revocation and mobile/desktop layouts.
These browser tests create no production accounts, fixtures, invitations or emails.

`tests/image_save_browser.py` also checks the direct mobile image action,
transient user activation, image regeneration after edits, native cancellation,
desktop Pictures-folder saving, write-failure cleanup and unsupported-browser
previews. Native share/file-picker APIs are mocked, so no OS app receives an image
and no real desktop file is written by the test. Available photo-library actions
still depend on the device and browser.
