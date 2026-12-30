"""Owner, captain and teammate views by season; intercepted synthetic services, no production writes."""
import copy
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from stats_view_browser import API, BASE, M, OLD, S, data, errors, ids, new_context, players

CAPTAIN_BUTTON = 'Captain: add player details'
TEAMMATE = ids[2]
SHOTS = Path('artifacts')


def open_as(browser, access, width=390):
    context, page, state, respond = new_context(browser, 'captain' if access.get('owner') or access['captainSeasonIds'] else 'player', width)
    writes = []
    access = dict(member=True, role='captain' if access.get('owner') else 'player', owner=False, playerId=ids[1], ownerInvite=False) | access
    accounts = [
        dict(playerId=ids[1], status='active', email='owner@example.test', role='captain', owner=True, ownerInvited=False, captainSeasonIds=[], expiresAt=None),
        dict(playerId=TEAMMATE, status='active', email='teammate@example.test', role='player', owner=False, ownerInvited=False, captainSeasonIds=[], expiresAt=None),
    ]

    def roles(route):
        name = route.request.url.split('/rpc/')[-1].split('?')[0]
        body = route.request.post_data_json if route.request.post_data else {}
        if route.request.method == 'OPTIONS':
            return respond(route, None)
        if name == 'get_team_access':
            return respond(route, access)
        if name == 'get_player_accounts':
            return respond(route, accounts)
        if name in ['save_roster_player', 'link_captain_profile', 'remove_club_owner']:
            writes.append((name, body))
            if name == 'link_captain_profile':
                access['playerId'] = body['p_player_id']
            if name == 'remove_club_owner':
                access.update(owner=False, role='player')
            return respond(route, None)
        if name in ['set_season_captain', 'set_owner_invite', 'answer_owner_invite']:
            writes.append((name, body))
            if name == 'set_season_captain':
                accounts[1]['captainSeasonIds'] = [body['p_season_id']] if body['p_captain'] else []
            if name == 'set_owner_invite':
                accounts[1]['ownerInvited'] = body['p_invited']
            if name == 'answer_owner_invite':
                access.update(ownerInvite=False, owner=body['p_accept'])
                state['kind'] = 'captain'
            return respond(route, None)
        route.fallback()

    context.route(API + '/rest/v1/rpc/**', roles)
    page.on('dialog', lambda dialog: dialog.accept())
    return context, page, writes


def choose(page, season):
    page.get_by_role('combobox', name='Season', exact=True).select_option(season)


def fits(page, width=390):
    assert page.evaluate('document.documentElement.scrollWidth') <= width


# The old season also needs a result to open.
data['matches'].append({**copy.deepcopy(data['matches'][0]), 'id': M[:-1] + '9', 'seasonId': OLD, 'opponent': 'Old Rivals'})

if __name__ == '__main__':
    SHOTS.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])

        # Captains the current season and only plays in the old one.
        context, page, _ = open_as(browser, dict(captainSeasonIds=[S], teamSeasonIds=[OLD]))
        page.goto(BASE + '/results/', wait_until='networkidle')
        page.get_by_role('button', name='Past United', exact=True).click()
        expect(page.get_by_role('link', name=CAPTAIN_BUTTON)).to_be_visible()
        page.keyboard.press('Escape')
        choose(page, OLD)
        page.get_by_role('button', name='Old Rivals', exact=True).click()
        expect(page.get_by_role('dialog')).to_be_visible()
        expect(page.get_by_role('link', name=CAPTAIN_BUTTON)).to_have_count(0)
        page.goto(BASE + '/captain/', wait_until='networkidle')
        expect(page.get_by_role('heading', name='You don’t captain this season.')).to_be_visible()
        expect(page.get_by_role('navigation', name='Captain tools')).to_have_count(0)
        fits(page)
        page.screenshot(path=SHOTS / 'roles-other-season-390.png')
        page.get_by_role('button', name='Current season', exact=True).click()
        expect(page.get_by_role('button', name='Captain menu')).to_be_visible()
        page.goto(BASE + '/captain/season/', wait_until='networkidle')
        expect(page.get_by_role('button', name='Save season details')).to_be_visible()
        for owner_only in ['Add a season', 'Delete season']:
            expect(page.get_by_role('button', name=owner_only)).to_have_count(0)
        expect(page.get_by_role('region', name='Season captains')).to_have_count(0)
        page.goto(BASE + '/captain/access/', wait_until='networkidle')
        expect(page.get_by_text('teammate@example.test')).to_be_visible()
        for owner_only in ['Make owner', 'Revoke access', 'Link my profile']:
            expect(page.get_by_role('button', name=owner_only)).to_have_count(0)
        context.close()

        # Plays in the old season only.
        context, page, _ = open_as(browser, dict(captainSeasonIds=[], teamSeasonIds=[OLD]))
        page.goto(BASE + '/results/', wait_until='networkidle')
        page.get_by_role('button', name='Past United', exact=True).click()
        expect(page.get_by_role('dialog')).to_be_visible()
        expect(page.get_by_role('link', name=CAPTAIN_BUTTON)).to_have_count(0)
        page.goto(BASE + '/team/', wait_until='networkidle')
        expect(page.get_by_role('heading', name='You’re not on this season’s team.')).to_be_visible()
        expect(page.locator('footer').get_by_role('link', name='Captain’s area')).to_have_count(0)
        fits(page)
        page.screenshot(path=SHOTS / 'roles-not-on-team-390.png')
        choose(page, OLD)
        expect(page.locator('.matchday-fixture')).to_contain_text('Old Rivals')
        context.close()

        # The owner chooses captains and invites another owner.
        context, page, writes = open_as(browser, dict(owner=True, captainSeasonIds=[], teamSeasonIds=[S]))
        page.goto(BASE + '/captain/season/', wait_until='networkidle')
        captains = page.get_by_role('region', name='Season captains')
        captains.get_by_role('button', name=f'Make {players[2]["name"]} a captain').click()
        expect(captains.locator('.pill')).to_have_text('Captain')
        assert writes == [('set_season_captain', dict(p_season_id=S, p_player_id=TEAMMATE, p_captain=True))], writes
        fits(page)
        captains.scroll_into_view_if_needed()
        page.screenshot(path=SHOTS / 'roles-captains-390.png')
        expect(page.get_by_role('button', name='Delete season')).to_be_visible()
        page.get_by_role('button', name='Add a season').click()
        form = page.locator('.season-setup-form')
        for field, value in [('Team name this season', 'Test Team'), ('League name', 'Test League'), ('League location', 'Test Pitch')]:
            form.get_by_label(field, exact=True).fill(value)
        form.get_by_role('button', name='Continue', exact=True).click()
        forward = form.locator('.season-roster-choice').filter(has_text='Bring captains forward')
        forward.get_by_role('checkbox', name=players[2]['name']).check()
        page.goto(BASE + '/captain/access/', wait_until='networkidle')
        row = page.locator('.account-list article').filter(has_text='teammate@example.test')
        expect(row).to_contain_text('Captain')
        row.get_by_role('button', name='Make owner').click()
        expect(row.get_by_role('button', name='Cancel owner invitation')).to_be_visible()
        expect(row.get_by_role('button', name='Recovery link')).to_have_count(0)
        fits(page)
        row.scroll_into_view_if_needed()
        page.screenshot(path=SHOTS / 'roles-accounts-390.png')
        context.close()

        # An owner with no profile links themselves while adding a player.
        context, page, writes = open_as(browser, dict(owner=True, playerId=None, captainSeasonIds=[], teamSeasonIds=[]))
        page.goto(BASE + '/captain/roster/', wait_until='networkidle')
        page.get_by_role('button', name='Add player', exact=True).click()
        form = page.locator('.management-form')
        form.get_by_label('Player name', exact=True).fill('Owner Player')
        form.get_by_role('checkbox', name='This is me').check()
        fits(page)
        page.screenshot(path=SHOTS / 'roles-this-is-me-390.png')
        form.get_by_role('button', name='Save player').click()
        expect(page.get_by_text('Player saved and linked to your account.')).to_be_visible()
        assert [name for name, _ in writes] == ['save_roster_player', 'link_captain_profile'], writes
        assert writes[1][1]['p_player_id'] == writes[0][1]['p_player']['id']
        page.get_by_role('button', name='Add player', exact=True).click()
        expect(form).to_be_visible()
        expect(form.get_by_role('checkbox', name='This is me')).to_have_count(0)
        context.close()

        # An owner who doesn't play can still step down.
        context, page, writes = open_as(browser, dict(owner=True, playerId=None, captainSeasonIds=[], teamSeasonIds=[]))
        page.goto(BASE + '/captain/access/', wait_until='networkidle')
        own = page.locator('.management-form').filter(has_text='Your own roster profile')
        own.scroll_into_view_if_needed()
        page.screenshot(path=SHOTS / 'roles-step-down-390.png')
        own.get_by_role('button', name='Stop being an owner').click()
        expect(page.get_by_text('Owner removed.')).to_be_visible()
        assert writes[0][0] == 'remove_club_owner' and writes[0][1]['p_player_id'] is None, writes
        context.close()

        # The invited person accepts before anything changes.
        context, page, writes = open_as(browser, dict(captainSeasonIds=[], teamSeasonIds=[S], ownerInvite=True))
        page.goto(BASE + '/', wait_until='networkidle')
        invitation = page.get_by_role('region', name='Owner invitation')
        fits(page)
        page.screenshot(path=SHOTS / 'roles-owner-invite-390.png')
        invitation.get_by_role('button', name='Accept').click()
        expect(invitation).to_have_count(0)
        assert writes[0][0] == 'answer_owner_invite' and writes[0][1]['p_accept'] is True
        page.goto(BASE + '/captain/', wait_until='networkidle')
        expect(page.get_by_role('button', name='Captain menu')).to_be_visible()
        context.close()
        browser.close()
    assert not errors, errors
    print('club roles views verified')
