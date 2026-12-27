"""Result pop-up, Players list and captain menu by role, with synthetic services."""

import base64
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from stats_view_browser import BASE, M, errors, ids, names, new_context

SHOTS = Path("artifacts")


def fits(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


if __name__ == "__main__":
    SHOTS.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"]
        )
        drawing = browser.new_page(viewport=dict(width=64, height=64))
        drawing.set_content("<body style='background:#5a8f7b'>")
        portrait = base64.b64encode(drawing.screenshot(type="jpeg")).decode()

        for kind in [None, "outsider", "player", "captain"]:
            context, page, state, respond = new_context(browser, kind, 390)
            photo_calls = []

            def extras(route):
                if route.request.method == "OPTIONS":
                    respond(route, None)
                    return
                assert kind in ["player", "captain"], "Private photo requested without access"
                player = route.request.post_data_json["p_player_id"]
                photo_calls.append(player)
                respond(route, dict(photo=portrait) if player == ids[1] else {})

            context.route("**/rpc/get_member_profile_extras", extras)

            # Only a captain's data is complete enough to count attendance.
            page.goto(f"{BASE}/results/?match={M}", wait_until="networkidle")
            dialog = page.get_by_role("dialog")
            expect(dialog).to_contain_text("On the scoresheet")
            expect(dialog).to_contain_text(names[0])
            if kind == "captain":
                expect(dialog).to_contain_text("2 recorded · partial")
                expect(dialog).to_contain_text("Scorer attribution is partial")
            else:
                for text in ["Attendance", "recorded", "Scorer attribution"]:
                    expect(dialog).not_to_contain_text(text)
                expect(dialog).to_contain_text("Only players with public profiles are named.")

            if kind not in ["player", "captain"]:
                state["all_private"] = True
                page.goto(f"{BASE}/results/?match={M}", wait_until="networkidle")
                expect(dialog).to_be_visible()
                expect(dialog).not_to_contain_text("On the scoresheet")
                page.goto(BASE + "/players/", wait_until="networkidle")
                expect(page.get_by_role("heading", name="No public profiles to show.")).to_be_visible()
                expect(page.get_by_role("link", name="Team sign-in", exact=True)).to_have_count(0 if kind else 1)
                expect(page.get_by_role("button", name="Clear filters")).to_have_count(0)
                page.screenshot(path=SHOTS / f"players-private-{kind or 'public'}-390.png")
                context.close()
                continue

            page.goto(BASE + "/players/", wait_until="networkidle")
            rows = page.locator(".player-row")
            expect(rows).to_have_count(15)
            row = rows.filter(has_text=names[1])
            expect(row.locator("img")).to_have_count(1)
            expect(rows.filter(has_text=names[0]).locator(".player-picture")).to_have_text("1")
            expect(row.locator(".player-row-stat")).to_contain_text(["1", "2", "4"])
            for width in [1440, 390, 320]:
                page.set_viewport_size(dict(width=width, height=1000))
                fits(page)
                page.screenshot(path=SHOTS / f"players-list-{kind}-{width}.png")
            # Refreshing the list reuses the photos already downloaded.
            page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            page.wait_for_timeout(300)
            calls = len(photo_calls)
            assert calls == len(set(photo_calls)), "A photo was downloaded twice"
            page.evaluate('window.dispatchEvent(new Event("focus"))')
            expect(row.locator("img")).to_have_count(1)
            page.wait_for_timeout(300)
            assert len(photo_calls) == calls

            if kind == "captain":
                page.set_viewport_size(dict(width=390, height=844))
                page.goto(BASE + "/captain/roster/", wait_until="networkidle")
                menu = page.get_by_role("button", name="Captain menu")
                links = page.get_by_role("navigation", name="Captain tools")
                expect(menu).to_contain_text("Roster")
                expect(links).to_be_hidden()
                menu.click()
                expect(links.get_by_role("link")).to_have_count(7)
                expect(page.get_by_role("button", name="Sign out", exact=True)).to_be_visible()
                fits(page)
                page.screenshot(path=SHOTS / "captain-menu-390.png")
                page.keyboard.press("Escape")
                expect(links).to_be_hidden()
                menu.click()
                links.get_by_role("link", name="Fixtures", exact=True).click()
                expect(page.get_by_role("button", name="Add fixture", exact=True)).to_be_visible()
                expect(menu).to_contain_text("Fixtures")
                expect(links).to_be_hidden()
                page.set_viewport_size(dict(width=1440, height=900))
                expect(links).to_be_visible()
                expect(menu).to_be_hidden()
                page.screenshot(path=SHOTS / "captain-menu-1440.png")
            context.close()
        assert not errors, errors
        browser.close()
    print("PASS result pop-up by role, private Players page, photo list and captain menu")
