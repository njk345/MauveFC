"""Every page has one plain title with its slogan underneath, on phone and desktop."""

from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from stats_view_browser import BASE, errors, new_context

SHOTS = Path("artifacts/page-headings")
PAGES = [
    ("/schedule/", "Schedule", "See you on Thursday."),
    ("/results/", "Results", "The results are in."),
    ("/stats/", "Stats", "Our game, by the numbers."),
    ("/team/", "Team", "Our club. Our corner."),
    ("/install/", "Add to home screen", "Your club. One tap away."),
    ("/captain/", "Enter a result", "From final whistle to final score."),
    ("/captain/stats/", "Player stats", "Every contribution counts."),
    ("/captain/fixtures/", "Fixtures", "Set the next kickoff."),
    ("/captain/roster/", "Roster", "Build the squad."),
    ("/captain/access/", "Player accounts", "Bring the squad inside."),
    ("/captain/season/", "Seasons", "Your seasons, together."),
]

if __name__ == "__main__":
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"]
        )
        for width in [390, 1440]:
            context, page, state, respond = new_context(browser, "captain", width)
            context.route("**/rpc/get_player_accounts*", lambda route: respond(route, []))
            for path, title, slogan in PAGES:
                page.goto(BASE + path, wait_until="networkidle")
                heading = page.locator(".page-heading")
                expect(heading.get_by_role("heading", name=title, exact=True)).to_be_visible()
                expect(heading.locator(".page-slogan")).to_have_text(slogan)
                expect(heading.locator(".eyebrow")).to_have_count(0)
                expect(page.get_by_role("heading", level=1)).to_have_count(1)
                assert page.evaluate(
                    "document.documentElement.scrollWidth <= innerWidth"
                ), f"{path} overflows at {width}"
                name = path.strip("/").replace("/", "-")
                page.screenshot(path=SHOTS / f"{name}-{width}.png", full_page=True)
            context.close()

            context, page, state, respond = new_context(browser, None, width)
            page.goto(BASE + "/login/", wait_until="networkidle")
            expect(page.get_by_role("heading", name="Sign in", exact=True)).to_be_visible()
            expect(page.get_by_text("Welcome to the club.", exact=True)).to_be_visible()
            page.screenshot(path=SHOTS / f"login-{width}.png")
            context.close()
        assert not errors, errors
        browser.close()
    print("PASS plain titles with slogans on every page, phone and desktop")
