"""Home RSVP and result entry before kickoff, with intercepted synthetic services."""

import copy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from stats_view_browser import BASE, M, S, data, errors, ids, new_context

FUTURE = "77777777-7777-4777-8777-777777777799"

if __name__ == "__main__":
    future = copy.deepcopy(data["matches"][0])
    future.update(id=FUTURE, opponent="Future United", kickoff="2099-10-01T23:00:00Z",
                  status="scheduled", round=3)
    future.pop("result")
    data["matches"].append(future)
    artifacts = Path("artifacts")
    artifacts.mkdir(exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"]
        )
        for kind in [None, "outsider", "player", "captain"]:
            context, page, state, respond = new_context(browser, kind, 390)
            replies, control = [], dict(fail=False, on_roster=True, writes=0)

            def team_club(route):
                if route.request.method == "OPTIONS":
                    respond(route, None)
                    return
                assert kind in ["player", "captain"], "Private team data requested without access"
                if control["fail"]:
                    respond(route, dict(message="Contract failure"), 503)
                    return
                roster = [r for r in data["roster"] if control["on_roster"] or r["playerId"] != ids[1]]
                respond(route, {**data, "roster": roster, "lineups": [], "rsvps": replies})

            def save_rsvp(route):
                if route.request.method == "OPTIONS":
                    respond(route, None)
                    return
                body = route.request.post_data_json
                assert body["p_match_id"] == FUTURE
                control["writes"] += 1
                replies.clear()
                if body["p_response"]:
                    replies.append(dict(matchId=FUTURE, playerId=ids[1], response=body["p_response"],
                                        updatedAt="2026-12-25T12:00:00Z", needsConfirmation=False))
                respond(route, None)

            context.route("**/rpc/get_team_club", team_club)
            context.route("**/rpc/save_match_rsvp", save_rsvp)
            page.goto(BASE + "/mauve-fc/", wait_until="networkidle")
            card = page.locator(".home-next-match")
            expect(card).to_contain_text("Future United")
            answer = lambda name: card.get_by_role("button", name=name, exact=True)

            if kind in [None, "outsider"]:
                expect(card.locator(".rsvp-control")).to_have_count(0)
                context.close()
                continue

            expect(answer("In")).to_be_enabled()
            expect(answer("In")).to_have_attribute("aria-pressed", "false")
            answer("In").click()
            expect(answer("In")).to_have_attribute("aria-pressed", "true")
            answer("Out").click()
            expect(answer("Out")).to_have_attribute("aria-pressed", "true")
            expect(answer("In")).to_have_attribute("aria-pressed", "false")
            for width in [390, 320, 1440]:
                page.set_viewport_size(dict(width=width, height=1000))
                page.screenshot(path=artifacts / f"home-rsvp-{kind}-{width}.png")
                assert page.evaluate("document.documentElement.scrollWidth") <= width
            page.reload(wait_until="networkidle")
            expect(answer("Out")).to_have_attribute("aria-pressed", "true")
            assert control["writes"] == 2

            if kind == "player":
                control["fail"] = True
                page.reload(wait_until="networkidle")
                expect(card).to_contain_text("Your RSVP could not be loaded.")
                control["fail"] = False
                answer("Try again").click()
                expect(answer("Out")).to_have_attribute("aria-pressed", "true")
                control["on_roster"] = False
                page.reload(wait_until="networkidle")
                expect(card).to_contain_text("Ask your captain to link you")
                expect(answer("In")).to_have_count(0)
            else:
                # Every played game has a result, so entry opens on one of those.
                page.set_viewport_size(dict(width=390, height=1000))
                page.goto(BASE + "/captain/", wait_until="networkidle")
                chooser = page.get_by_role("combobox", name="Choose a match", exact=True)
                expect(chooser).to_have_value(data["matches"][1]["id"])
                proceed = page.get_by_role("button", name="Add player details", exact=True)
                expect(proceed).to_be_enabled()
                chooser.select_option(FUTURE)
                expect(page.locator(".kickoff-note")).to_contain_text("hasn’t been played yet")
                expect(proceed).to_be_disabled()
                page.screenshot(path=artifacts / "result-before-kickoff-390.png", full_page=True)
                # A forfeit can be decided before kickoff.
                page.get_by_role("combobox", name="Result basis", exact=True).select_option("forfeit")
                expect(page.locator(".kickoff-note")).to_have_count(0)
                expect(proceed).to_be_enabled()
            context.close()
        assert not errors, errors
        browser.close()
    print("PASS Home RSVP by role, saving, retry and eligibility; no played score before kickoff")
