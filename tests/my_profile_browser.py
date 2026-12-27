"""Member personalization with intercepted services and a synthetic photo."""
import base64
import copy
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from stats_view_browser import API, BASE, C, OLD, S, data, errors, ids, new_context

PLAYER = ids[1]
profile = {
    **data['players'][1], 'isPublic': True, 'version': '1', 'photo': None,
    'email': 'original@example.test', 'phone': '', 'shareEmail': False,
    'sharePhone': False, 'preferredPositions': [],
}
data['players'][1]['isPublic'] = True
writes = []


def setup(browser, kind, width=1440, owner=False):
    context, page, state, respond = new_context(browser, kind, width)
    state['profile_calls'] = 0

    def rpc(route):
        name = route.request.url.rsplit('/', 1)[-1]
        if route.request.method == 'OPTIONS':
            respond(route, None)
            return
        args = route.request.post_data_json
        assert args['p_club_id'] == C
        if name == 'get_team_access':
            respond(route, {'member': bool(state['kind']), 'role': state['kind'],
                            'playerId': PLAYER if owner else ids[0]})
        elif name == 'get_my_player_profile':
            assert state['kind'] and owner
            state['profile_calls'] += 1
            respond(route, profile)
        elif name == 'save_my_player_profile':
            assert state['kind'] and owner and args['p_expected_version'] == profile['version']
            fields = args['p_changes']
            assert set(fields) <= {'isPublic','bio','hometown','preferredPositions','email','phone','shareEmail','sharePhone','photo'}
            writes.append(copy.deepcopy(fields))
            if fields.get('photo'):
                assert base64.b64decode(fields['photo']).startswith(b'\xff\xd8\xff')
            profile.update(fields)
            profile['version'] = str(int(profile['version']) + 1)
            for key in ['isPublic', 'bio', 'hometown', 'preferredPositions']:
                data['players'][1][key] = profile[key]
            respond(route, profile)
        elif name == 'get_member_profile_extras':
            assert state['kind']
            if args['p_player_id'] != PLAYER:
                respond(route, {})
                return
            extras = {}
            if profile['photo']:
                extras['photo'] = profile['photo']
            if profile['shareEmail']:
                extras['email'] = profile['email']
            if profile['sharePhone']:
                extras['phone'] = profile['phone']
            respond(route, extras)
        else:
            snapshot = copy.deepcopy(data)
            snapshot['players'] = [{key: value for key, value in p.items() if key != 'preferredPositions'}
                                   for p in data['players'] if p['isPublic']]
            public_ids = {p['id'] for p in snapshot['players']}
            snapshot['roster'] = [row for row in snapshot['roster'] if row['playerId'] in public_ids]
            for match in snapshot['matches']:
                if match.get('result'):
                    match['result']['stats'] = [row for row in match['result']['stats'] if row['playerId'] in public_ids]
            respond(route, snapshot)

    for name in ['get_team_access', 'get_my_player_profile', 'save_my_player_profile',
                 'get_member_profile_extras', 'get_public_club']:
        context.route(API + '/rest/v1/rpc/' + name, rpc)
    return context, page, state


def check_width(page, width):
    assert page.evaluate('document.documentElement.scrollWidth') <= width


if __name__ == '__main__':
    Path('artifacts').mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
        context, page, state = setup(browser, 'player', owner=True)
        page.goto(BASE+'/players/', wait_until='networkidle')
        page.get_by_role('link', name='My profile', exact=True).click()
        expect(page.get_by_role('heading', name='My profile', exact=True)).to_be_visible()
        expect(page.get_by_role('checkbox', name='Show my profile on the public site')).to_be_checked()
        expect(page.get_by_label('Contact email', exact=True)).to_have_value('original@example.test')
        expect(page.get_by_role('checkbox', name='Share email with teammates')).not_to_be_checked()
        expect(page.get_by_role('checkbox', name='Share phone with teammates')).to_be_disabled()
        expect(page.get_by_role('button', name='Save profile', exact=True)).to_be_disabled()
        bio = 'I like to play out of the back and talk about football after the match.'
        page.get_by_role('textbox', name='Bio', exact=True).fill(bio)
        page.get_by_label('Hometown', exact=True).fill('Brooklyn')
        page.get_by_role('checkbox', name='Right back', exact=True).check()
        page.get_by_role('checkbox', name='Left wing', exact=True).check()
        page.get_by_label('Contact email', exact=True).fill('shared@example.test')
        page.get_by_label('Phone', exact=True).fill('212 555 0185')
        page.get_by_role('checkbox', name='Share email with teammates').check()
        png = page.evaluate("""() => {
            const canvas = document.createElement('canvas');
            canvas.width = 680;
            canvas.height = 480;
            const ctx = canvas.getContext('2d');
            const sky = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
            sky.addColorStop(0, '#44344f'); sky.addColorStop(1, '#ae85a2');
            ctx.fillStyle = sky; ctx.fillRect(0, 0, 680, 480);
            ctx.fillStyle = '#e0e8b7'; ctx.beginPath(); ctx.arc(340, 195, 82, 0, 2*Math.PI); ctx.fill();
            ctx.beginPath(); ctx.ellipse(340, 440, 155, 145, 0, 0, 2*Math.PI); ctx.fill();
            return canvas.toDataURL('image/png').split(',')[1];
        }""")
        page.locator('input[type=file]').set_input_files(
            {'name':'synthetic-portrait.png','mimeType':'image/png','buffer':base64.b64decode(png)})
        preview = page.locator('.my-profile-portrait img')
        expect(preview).to_be_visible()
        assert preview.evaluate('async (img)=>{await img.decode();return img.naturalWidth===384&&img.naturalHeight===384}')
        page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(page.get_by_role('textbox', name='Bio', exact=True)).to_have_value(bio)
        assert state['profile_calls'] == 1
        for width in [1440,390,320]:
            page.set_viewport_size({'width':width,'height':1000})
            check_width(page, width)
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=f'artifacts/my-profile-editor-{width}.png', full_page=True)
        page.get_by_role('button', name='Save profile', exact=True).click()
        expect(page.get_by_text('Profile saved.', exact=True)).to_be_visible()
        assert writes[0]['email'] == 'shared@example.test' and writes[0]['shareEmail']
        assert not writes[0]['sharePhone'] and writes[0]['phone'] == '212 555 0185'
        assert set(writes[0]['preferredPositions']) == {'Left wing','Right back'}
        page.get_by_role('link', name='View profile', exact=True).click()
        expect(page.locator('.profile-bio').get_by_text(bio, exact=True)).to_be_visible()
        expect(page.get_by_role('link', name='shared@example.test')).to_have_attribute('href','mailto:shared@example.test')
        expect(page.get_by_text('212 555 0185')).to_have_count(0)
        expect(page.locator('.has-player-portrait img')).to_be_visible()
        expect(page.get_by_role('link', name='Edit my profile')).to_be_visible()
        check_width(page, 320)
        page.screenshot(path='artifacts/my-profile-view-320.png',full_page=True)

        for kind in ['player', None]:
            other, view, _ = setup(browser, kind, width=390)
            view.goto(BASE+'/players/profile/?id='+PLAYER,wait_until='networkidle')
            expect(view.get_by_text(bio,exact=True)).to_be_visible()
            expect(view.get_by_role('link', name='Edit my profile')).to_have_count(0)
            expect(view.locator('.has-player-portrait img')).to_have_count(1 if kind else 0)
            expect(view.get_by_role('link', name='shared@example.test')).to_have_count(1 if kind else 0)
            expect(view.get_by_text('212 555 0185')).to_have_count(0)
            if not kind:
                view.goto(BASE+'/players/me/', wait_until='networkidle')
                expect(view.get_by_role('link', name='Team sign-in')).to_be_visible()
                expect(view.get_by_label('Contact email', exact=True)).to_have_count(0)
            other.close()

        # The list was already open before the photo was added.
        page.get_by_role('link', name='The squad').click()
        row = page.locator('.player-row').filter(has_text=profile['name'])
        expect(row.locator('img')).to_have_count(1)
        row.click()
        page.get_by_role('link', name='Edit my profile').click()
        page.get_by_role('checkbox', name='Show my profile on the public site').uncheck()
        page.get_by_role('button', name='Remove photo', exact=True).click()
        page.get_by_role('checkbox', name='Share email with teammates').uncheck()
        page.get_by_role('checkbox', name='Share phone with teammates').check()
        page.get_by_role('button', name='Save profile', exact=True).click()
        expect(page.get_by_text('Profile saved.', exact=True)).to_be_visible()
        assert writes[-1]['photo'] is None and not writes[-1]['shareEmail'] and writes[-1]['sharePhone']
        assert writes[-1]['isPublic'] is False
        page.get_by_role('link', name='View profile', exact=True).click()
        expect(page.get_by_role('link',name='212 555 0185')).to_be_visible()
        expect(page.get_by_role('link',name='shared@example.test')).to_have_count(0)
        expect(page.locator('.has-player-portrait img')).to_have_count(0)
        public, view, _ = setup(browser, None, width=390)
        view.goto(BASE+'/players/profile/?id='+PLAYER,wait_until='networkidle')
        expect(view.get_by_role('heading', name='Player not found.')).to_be_visible()
        view.goto(BASE+'/players/',wait_until='networkidle')
        for season in [S, OLD]:
            view.get_by_role('combobox', name='Season', exact=True).select_option(season)
            expect(view.locator('.player-row').filter(has_text=profile['name'])).to_have_count(0)
        page.get_by_role('link', name='Edit my profile').click()
        page.get_by_role('checkbox', name='Show my profile on the public site').check()
        page.get_by_role('button', name='Save profile', exact=True).click()
        expect(page.get_by_text('Profile saved.', exact=True)).to_be_visible()
        assert writes[-1]['isPublic'] is True
        view.reload(wait_until='networkidle')
        expect(view.locator('.player-row').filter(has_text=profile['name'])).to_have_count(1)
        public.close()
        assert not errors, errors
        context.close()
        browser.close()
    print('PASS profile editing, JPEG crop, sharing, and player visibility across seasons and screen sizes')
