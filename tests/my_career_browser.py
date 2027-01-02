"""My Career, with synthetic services. Serve `out/` as for club_setup_browser.py."""

import os

from playwright.sync_api import expect, sync_playwright

from club_setup_browser import (
    BASE, MAUVE, PENGUINS, SHOTS, club, errors, fits, go, open_world, snapshot, world)


def entry(club_id, n, name, team, apps, goals, assists, wdl, rostered=True):
    known = apps is not None
    return dict(
        clubId=club_id, rostered=rostered,
        season=dict(id=f"66666666-6666-4666-8666-{n:012}", name=name, teamName=team,
                    competition="Test league", format="7v7", year=2026, term="Fall"),
        appearances=apps or 0, goals=goals or 0, assists=assists or 0,
        appearancesKnown=known, goalsKnown=goals is not None, assistsKnown=assists is not None,
        wins=wdl[0], draws=wdl[1], losses=wdl[2])


def coming(club_id, n, team, opponent, kickoff, **changes):
    return dict(id=f"77777777-7777-4777-8777-{n:012}", clubId=club_id, teamName=team, opponent=opponent,
                kickoff=kickoff, timeZone="America/New_York", venue="Test pitch", canRsvp=True,
                response=None, needsConfirmation=False) | changes


def full_career():
    return dict(
        clubs=[dict(id=MAUVE, name="Mauve FC", slug="mauve-fc", color="mauve", owner=True, playerId="p1"),
               dict(id=PENGUINS, name="Prospect Park Penguins", slug="penguins", color="navy",
                    owner=False, playerId="p2")],
        seasons=[entry(MAUVE, 1, "Fall 2026", "Mauve FC", 8, 5, 3, (5, 1, 2)),
                 entry(PENGUINS, 2, "Fall 2026", "Penguins Thursday", 6, 2, None, (2, 2, 2)),
                 entry(PENGUINS, 3, "Spring 2026", "Penguins", 1, 0, 0, (0, 0, 1), rostered=False),
                 entry(PENGUINS, 4, "Winter 2026", "Penguins", None, None, None, (0, 0, 0))],
        upcoming=[coming(PENGUINS, 2, "Penguins Thursday", "Iceberg FC", "2099-01-01T20:00:00Z", response="in"),
                  coming(MAUVE, 1, "Mauve FC", "Mauve Rivals", "2099-01-03T20:00:00Z", needsConfirmation=True,
                         response="in"),
                  coming(MAUVE, 3, "Mauve FC", "Guest Opponents", "2099-01-05T20:00:00Z", canRsvp=False),
                  coming(MAUVE, 4, "Mauve FC", "Four", "2099-01-06T20:00:00Z"),
                  coming(MAUVE, 5, "Mauve FC", "Five", "2099-01-07T20:00:00Z"),
                  coming(MAUVE, 6, "Mauve FC", "Undated United", None)])


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.getenv("MAUVE_CHROMIUM", "/usr/bin/chromium"), headless=True, args=["--no-sandbox"])

        w = world(signed_in=False)
        context, page = open_world(browser, w); page.set_default_timeout(8000)
        go(page, "/me/")
        expect(page.get_by_role("link", name="Sign in", exact=True)).to_have_attribute("href", "/login/?page=career")
        assert not [c for c in w["calls"] if c[0] == "get_my_career"]
        page.get_by_role("link", name="Sign in", exact=True).click()
        page.get_by_label("Email", exact=False).first.fill("owner@example.test")
        page.get_by_label("Password", exact=True).fill("correct horse battery")
        page.get_by_role("button", name="Sign in", exact=True).click()
        page.wait_for_url(BASE + "/me/")
        expect(page.get_by_text("You’re not in a club yet.", exact=False)).to_be_visible()
        context.close()
        print("PASS visitors see nothing, and signing in returns to My Career", flush=True)

        penguins = club(PENGUINS, "Prospect Park Penguins", "penguins", "navy", False, role="player")
        w = world(mine=[MAUVE, PENGUINS], career=full_career())
        w["clubs"].append(penguins)
        w["data"][PENGUINS] = snapshot(2, "Penguins", "Iceberg FC")
        context, page = open_world(browser, w); page.set_default_timeout(8000)
        go(page, "/mauve-fc/")
        page.get_by_role("button", name="Open navigation").click()
        page.get_by_role("navigation", name="Mobile navigation").get_by_role("link", name="My Career").click()
        page.wait_for_url(BASE + "/me/")
        expect(page).to_have_title("My Career · Sunday Club")
        totals = page.get_by_role("group", name="Career totals")
        for text in ["15", "7", "3", "7–3–5"]:
            expect(totals.get_by_text(text, exact=True)).to_be_visible()
        expect(page.get_by_text("Only you can see this on Sunday Club.")).to_be_visible()
        matches = page.locator(".career-upcoming li")
        expect(matches).to_have_count(5)
        for n, text in enumerate(["In", "Time changed", "Guest", "RSVP"]):
            expect(matches.nth(n).locator(".career-rsvp")).to_have_text(text)
        expect(matches.first.get_by_role("link")).to_have_attribute(
            "href", "/penguins/team/?match=77777777-7777-4777-8777-000000000002")
        fits(page)
        page.screenshot(path=SHOTS / "my-career-390.png", full_page=True)
        page.get_by_role("button", name="Show all 6").click()
        expect(matches).to_have_count(6)
        expect(matches.last).to_contain_text("Date TBC")
        assert page.locator(".career-seasons li").count() == 4
        page.get_by_role("combobox", name="Club", exact=True).select_option(label="Prospect Park Penguins")
        for text in ["7", "2–2–3"]:
            expect(totals.get_by_text(text, exact=True)).to_be_visible()
        expect(matches).to_have_count(1)
        expect(page.locator(".career-seasons li")).to_have_count(3)
        page.set_viewport_size(dict(width=1280, height=900))
        page.get_by_role("combobox", name="Club", exact=True).select_option("")
        fits(page)
        page.screenshot(path=SHOTS / "my-career-1280.png", full_page=True)
        go(page, "/mauve-fc/")
        page.screenshot(path=SHOTS / "my-career-club-header-1280.png")
        page.locator(".club-switcher").get_by_role("link", name="My Career").click()
        page.wait_for_url(BASE + "/me/")
        context.close()
        print("PASS totals, upcoming matches and the club filter agree", flush=True)

        w = world(mine=[MAUVE], career=full_career() | dict(
            clubs=[dict(id=MAUVE, name="Mauve FC", slug="mauve-fc", color="mauve", owner=True, playerId=None)],
            seasons=[], upcoming=[]), fail=True)
        context, page = open_world(browser, w); page.set_default_timeout(8000)
        go(page, "/me/")
        expect(page.get_by_text("We couldn’t load your career.", exact=False)).to_be_visible()
        w["fail"] = False
        page.get_by_role("button", name="Try again").click()
        expect(page.get_by_role("link", name="Link my profile")).to_have_attribute("href", "/mauve-fc/captain/access/")
        expect(page.get_by_text("Nothing scheduled right now.")).to_be_visible()
        expect(page.get_by_role("combobox", name="Club", exact=True)).to_have_count(0)
        expect(page.get_by_role("group", name="Career totals").get_by_text("—", exact=True)).to_have_count(4)
        context.close()
        print("PASS an unlinked owner is told how to link, and a failed load can be retried", flush=True)
        browser.close()
        assert not errors, errors
