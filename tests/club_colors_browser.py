"""Club colors in the confetti, formation builder and saved images, with synthetic services.

Serve `out/` with a host that answers unknown addresses with 404.html, as the
live host does. `python3 -m http.server` does not.
"""
import copy
import json
import os
import runpy
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ns = runpy.run_path("tests/club_setup_browser.py", run_name="shared")
BASE, API, MAUVE, PENGUINS = ns["BASE"], ns["API"], ns["MAUVE"], ns["PENGUINS"]
SHOTS = Path("artifacts")
S, OLD, NEXT = [f"66666666-6666-4666-8666-{n:012}" for n in (11, 12, 13)]
FINAL, OLD_FINAL, UPCOMING = [f"77777777-7777-4777-8777-{n:012}" for n in (11, 12, 13)]
ids = [f"00000000-0000-4000-8000-{n:012}" for n in range(1, 10)]
names = ["Alex Rowe", "Blair Finch", "Casey Lund", "Devon Marsh", "Emery Cole",
         "Frankie Hale", "Gray Nolan", "Harper Quill", "Indy Vale"]
sheet = dict(formation="2-3-1", starters=ids[:7], bench=ids[7:], benchPositions={ids[7]: 6})
errors = []


def final(id, season, opponent, home, away):
    return dict(id=id, seasonId=season, opponent=opponent, opponentCode="RV", color="#657293",
                kickoff="2026-06-01T20:00:00Z", venue="Test pitch", round=9, home=True,
                status="completed", revision=1, playoffRound="finals",
                result=dict(home=home, away=away, onFieldHome=home, onFieldAway=away, basis="played",
                            reason="", attendance="complete", scorers="complete", assists="complete",
                            ownGoals=0, published=True,
                            stats=[dict(playerId=ids[0], appeared=True, goals=home, assists=0)]))


def club_data(team):
    season = lambda id, name, **more: dict(id=id, name=name, teamName=team, competition="Test league",
                                           format="7v7", **more)
    return dict(
        players=[dict(id=id, name=names[i], number=i + 1, position="Midfielder", initials="XY",
                      hometown="", bio="", isPublic=True) for i, id in enumerate(ids)],
        seasons=[season(S, "Spring 2026", year=2026, term="Spring", completed=True),
                 season(OLD, "Fall 2025", year=2025, term="Fall", completed=True),
                 season(NEXT, "Fall 2026", year=2026, term="Fall")],
        roster=[dict(seasonId=s, playerId=id) for s in (S, OLD, NEXT) for id in ids],
        # Same score in both finals, so only the season tells them apart.
        matches=[final(FINAL, S, "Test Rivals", 3, 1), final(OLD_FINAL, OLD, "Old Rivals", 3, 1),
                 dict(id=UPCOMING, seasonId=NEXT, opponent="Next Rivals", opponentCode="NR", color="#657293",
                      kickoff="2099-01-01T20:00:00Z", venue="Test pitch", round=1, home=True,
                      status="scheduled", revision=0)])


def open_club(browser, slug, color, width=390, motion="no-preference"):
    id, name = (MAUVE, "Mauve FC") if slug == "mauve-fc" else (PENGUINS, "Test Penguins")
    world = ns["world"](mine=[id], clubs=[ns["club"](id, name, slug, color, True)], data={id: club_data(name)})
    return open_page(browser, world, width, motion)


def open_page(browser, world, width=390, motion="no-preference"):
    id = world["clubs"][0]["id"]
    context, page = ns["open_world"](browser, world, width)
    page.emulate_media(reduced_motion=motion)
    answers = dict(
        get_team_club=lambda: {**copy.deepcopy(world["data"][id]), "rsvps": [], "lineups": [
            dict(matchId=UPCOMING, payload=sheet, shared=True, updatedAt="2026-11-13T12:00:00Z",
                 revision=1, hasDraft=False)]},
        get_lineup_posts=lambda: [dict(id="official", matchId=UPCOMING, kind="official", payload=sheet,
                                       authorName="Captain", createdAt="2026-11-13T12:00:00Z", canDelete=False)],
        get_match_story=lambda: dict(recap=""),
        get_member_profile_extras=lambda: {},
        get_player_lineup_roles=lambda: [],
    )

    def answer(route):
        name = route.request.url.split("?")[0].rsplit("/", 1)[-1]
        if route.request.method == "OPTIONS" or name not in answers:
            return route.fallback()
        route.fulfill(status=200, content_type="application/json",
                      headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"},
                      body=json.dumps(answers[name]()))

    context.route(API + "/**", answer)
    return context, page


def colors_of(page, tokens):
    """What each palette color computes to on this page."""
    return page.evaluate("""tokens => tokens.map(token => {
        const probe = document.body.appendChild(document.createElement("span"));
        probe.style.color = token.startsWith("--") ? `var(${token})` : token;
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
    })""", tokens)


def background(locator):
    return locator.evaluate("e => getComputedStyle(e).backgroundColor")


def confetti_colors(page):
    return set(page.locator(".championship-confetti i").evaluate_all(
        "pieces => pieces.map(e => getComputedStyle(e).backgroundColor)"))


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
        for slug, color in [("mauve-fc", "mauve"), ("penguins", "navy")]:
            context, page = open_club(browser, slug, color)
            page.add_init_script("""
                window.fills = new Set();
                const fill = CanvasRenderingContext2D.prototype.fill;
                CanvasRenderingContext2D.prototype.fill = function (...args) {
                    window.fills.add(this.fillStyle);
                    return fill.apply(this, args);
                };
            """)
            page.goto(f"{BASE}/{slug}/", wait_until="domcontentloaded")
            pieces = page.locator(".championship-confetti i")
            expect(pieces).to_have_count(28)
            shirt, mauve, lime, lilac = colors_of(page, ["--shirt", "--mauve", "#dfeea2", "--lilac"])
            assert shirt == (lime if color == "mauve" else lilac)
            assert {shirt, mauve} <= confetti_colors(page)
            assert color == "mauve" or lime not in confetti_colors(page)

            # Moving straight to another title replays it, even mid-burst.
            season = page.get_by_role("combobox", name="Season", exact=True)
            for id in [OLD, S]:
                page.evaluate("document.querySelector('.championship-confetti').dataset.seen = 'yes'")
                season.select_option(id)
                expect(page.locator(".championship-confetti:not([data-seen])")).to_have_count(1)
                expect(page.locator(".championship-confetti")).to_have_count(1)
            expect(pieces).to_have_count(0, timeout=6000)
            season.select_option(OLD)
            expect(pieces).to_have_count(28)
            page.wait_for_timeout(1200)  # Let the pieces fall into view for the screenshot.
            page.locator(".championship-banner").screenshot(path=SHOTS / f"colors-{color}-confetti.png")

            page.goto(f"{BASE}/{slug}/team/", wait_until="networkidle")
            season.select_option(NEXT)
            pitch = page.locator(".formation-pitch").first
            expect(pitch).to_contain_text("Alex")
            assert background(pitch.locator(".formation-player-number").first) == shirt
            first = colors_of(page, ["--pitch"])[0]
            assert first in pitch.evaluate("e => getComputedStyle(e).backgroundImage")
            ns["fits"](page)
            pitch.screenshot(path=SHOTS / f"colors-{color}-pitch.png")

            # The saved image is drawn in the same colors as the page.
            page.get_by_role("button", name="Preview image", exact=True).first.click()
            expect(page.locator(".lineup-export-dialog img")).to_be_visible()
            same = page.evaluate("""colors => {
                const context = document.createElement("canvas").getContext("2d");
                return colors.every(color => (context.fillStyle = color, window.fills.has(context.fillStyle)));
            }""", [shirt, first])
            assert same, page.evaluate("[...window.fills]")
            page.locator(".lineup-export-dialog img").screenshot(path=SHOTS / f"colors-{color}-image.png")
            context.close()

            context, page = open_club(browser, slug, color, motion="reduce")
            page.goto(f"{BASE}/{slug}/", wait_until="networkidle")
            expect(page.locator(".home-champions")).to_be_visible()
            expect(page.locator(".championship-confetti")).to_have_count(0)

            page.goto(f"{BASE}/{slug}/players/", wait_until="networkidle")
            tabs = page.get_by_label("Player views").get_by_role("button")
            expect(tabs).to_have_text(["Season profiles", "Club directory"])
            context.close()
            print(f"PASS {color}: confetti replays, and it, the formation and its image use the club's colors", flush=True)

        # Mauve FC's pages are built ahead, but its owners can still change its color.
        data = club_data("Mauve FC")
        world = ns["world"](mine=[MAUVE], clubs=[ns["club"](MAUVE, "Stored name", "mauve-fc", "mauve", True)],
                            data={MAUVE: data})
        html = lambda page: page.locator("html")
        context, page = open_page(browser, world)
        page.goto(BASE + "/mauve-fc/captain/club/", wait_until="networkidle")
        expect(html(page)).to_have_attribute("data-club", "mauve")
        expect(page.get_by_label("Club name", exact=True)).to_have_count(0)
        expect(page.get_by_label("Club link", exact=True)).to_have_count(0)
        expect(page.locator("input[name=color][value=mauve]")).to_be_checked()
        page.locator("input[name=color][value=green]").check()
        page.locator(".club-form").screenshot(path=SHOTS / "colors-mauve-settings.png")
        page.get_by_role("button", name="Save color").click()
        expect(html(page)).to_have_attribute("data-club", "green")
        expect(page.locator("input[name=color][value=green]")).to_be_checked()
        saved = [body for name, body in world["calls"] if name == "update_club"]
        assert saved == [dict(p_club_id=MAUVE, p_name="Stored name", p_slug="mauve-fc", p_color="green")], saved
        ns["fits"](page)

        # The next page opens in the new color, before the lookup answers.
        page.route(API + "/rest/v1/rpc/find_club", lambda route: None)
        page.goto(BASE + "/mauve-fc/stats/", wait_until="domcontentloaded")
        assert html(page).get_attribute("data-club") == "green"
        page.wait_for_timeout(500)
        assert html(page).get_attribute("data-club") == "green"
        page.goto(BASE + "/login/", wait_until="domcontentloaded")
        assert html(page).get_attribute("data-club") != "green"
        context.close()

        world["signed_in"] = False
        context, page = open_page(browser, world)
        page.goto(BASE + "/mauve-fc/", wait_until="networkidle")
        expect(html(page)).to_have_attribute("data-club", "green")
        context.close()
        print("PASS an owner changes Mauve FC's color, and visitors see it without a new publication", flush=True)
        browser.close()
    assert not errors + ns["errors"], errors + ns["errors"]
