"""Captain removes a player from one season; synthetic APIs only, no production writes."""
import copy
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
from stats_view_browser import API, BASE, OLD, S, data, errors, ids, names, new_context

initial = copy.deepcopy(data)
initial['roster'] = [dict(seasonId=s, playerId=pid) for s, pid in [(S, ids[0]), (S, ids[1]), (OLD, ids[1])]]
old_match = copy.deepcopy(initial['matches'][0])
old_match.update(id='77777777-7777-4777-8777-777777777779', seasonId=OLD, opponent='Historical FC')
old_match['result']['stats'] = [dict(playerId=ids[1], appeared=True, goals=3, assists=0)]
initial['matches'].append(old_match)
RECORD = dict(appearances=1, goals=2, assists=4, hiddenGames=1, lineups=2, awards=1)


def setup(browser, width=1440, kind='captain'):
    data.clear()
    data.update(copy.deepcopy(initial))
    context, page, state, respond = new_context(browser, kind, width)
    state.update(removals=[], stale=False)

    def preview(route):
        if route.request.method == 'OPTIONS':
            respond(route, None)
            return
        body = route.request.post_data_json
        assert state['kind'] == 'captain' and body == dict(p_season_id=S, p_player_id=ids[1]), body
        respond(route, RECORD)

    def remove(route):
        if route.request.method == 'OPTIONS':
            respond(route, None)
            return
        body = route.request.post_data_json
        assert body == dict(p_season_id=S, p_player_id=ids[1], p_expected=RECORD), body
        state['removals'].append(body)
        if state['stale']:
            respond(route, dict(code='40001', message='This player’s season record changed. Review it again before removing them.'), 409)
            return
        data['roster'][:] = [r for r in data['roster'] if (r['seasonId'], r['playerId']) != (S, ids[1])]
        for m in data['matches']:
            if m['seasonId'] == S:
                m['result']['stats'] = [s for s in m['result']['stats'] if s['playerId'] != ids[1]]
        respond(route, None)

    context.route(API+'/rest/v1/rpc/preview_season_player_removal', preview)
    context.route(API+'/rest/v1/rpc/remove_season_player', remove)
    return context, page, state


if __name__ == '__main__':
    Path('artifacts').mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
        for width in [1440, 390, 320]:
            context, page, state = setup(browser, width)
            page.goto(BASE+'/captain/roster/', wait_until='networkidle')
            entries = page.locator('.management-list > button')
            expect(entries).to_have_count(2)
            page.get_by_role('button', name='Add player', exact=True).click()
            open_dialog = page.get_by_role('button', name='Remove from this season', exact=True)
            expect(open_dialog).to_have_count(0)
            entries.filter(has_text=names[1]).click()
            open_dialog.click()
            dialog = page.get_by_role('dialog')
            expect(dialog.get_by_role('listitem')).to_have_text(['1appearance', '2goals', '4assists'])
            expect(dialog).to_contain_text('2 saved lineups')
            expect(dialog).to_contain_text('MVP recognition in 1 game')
            expect(dialog).to_contain_text('Match scores stay the same')
            assert page.evaluate('document.documentElement.scrollWidth') <= width
            page.screenshot(path=f'artifacts/remove-season-player-{width}.png')
            dialog.get_by_role('button', name='Keep player', exact=True).click()
            expect(dialog).to_have_count(0)
            assert not state['removals'] and len(data['roster']) == 3
            # A record that changed after review must be reviewed again.
            open_dialog.click()
            state['stale'] = True
            dialog.get_by_role('button', name='Remove player', exact=True).click()
            expect(dialog.get_by_role('alert')).to_contain_text('season record changed')
            expect(dialog.get_by_role('button', name='Remove player', exact=True)).to_have_count(0)
            expect(entries).to_have_count(2)
            state['stale'] = False
            dialog.get_by_role('button', name='Review again', exact=True).click()
            dialog.get_by_role('button', name='Remove player', exact=True).click()
            expect(dialog).to_have_count(0)
            expect(entries).to_have_count(1)
            expect(page.locator('body')).to_contain_text(f'{names[1]} removed from Current season.')
            # Their profile keeps only the other season.
            page.goto(BASE+f'/players/profile/?id={ids[1]}', wait_until='networkidle')
            expect(page.locator('.profile-totals strong')).to_have_text(['1', '3', '0'])
            expect(page.locator('main')).to_contain_text('1 season on record')
            expect(page.locator('main')).to_contain_text('Historical FC')
            expect(page.locator('main')).not_to_contain_text('Past United')
            context.close()

        for kind in [None, 'player', 'outsider']:
            context, page, _ = setup(browser, 390, kind)
            page.goto(BASE+'/captain/roster/', wait_until='networkidle')
            expect(page.get_by_role('button', name='Remove from this season', exact=True)).to_have_count(0)
            context.close()
        assert not errors, errors
        browser.close()
        print('PASS season player removal: review counts, cancel, stale record, removal, remaining career, captain-only access, 1440/390/320px.')
