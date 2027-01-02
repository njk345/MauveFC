"""Starting, opening and switching clubs, with synthetic services.

Serve `out/` with a host that answers unknown addresses with 404.html, as the
live host does. `python3 -m http.server` does not.
"""

import base64
import copy
import json
import os
import re
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = os.getenv("MAUVE_BASE_URL", "http://127.0.0.1:3000")
settings = dict(
    line.split("=", 1)
    for line in Path(".env.production.local").read_text().splitlines()
    if "=" in line
)
API = settings["NEXT_PUBLIC_SUPABASE_URL"]
MAUVE = settings["NEXT_PUBLIC_MAUVE_CLUB_ID"]
PENGUINS = "22222222-2222-4222-8222-222222222222"
USER = "33333333-3333-4333-8333-333333333333"
SHOTS = Path("artifacts")
SHOTS.mkdir(exist_ok=True)
errors = []


def season(n, team):
    return dict(id=f"66666666-6666-4666-8666-{n:012}", name=f"{team} season", teamName=team,
                competition="Test league", format="7v7", year=2026, term="Fall")


def snapshot(n, team, opponent):
    s = season(n, team)
    return dict(players=[], seasons=[s], roster=[], matches=[dict(
        id=f"77777777-7777-4777-8777-{n:012}", seasonId=s["id"], opponent=opponent,
        opponentCode="OP", color="#657293", kickoff="2099-01-01T20:00:00Z", venue="Test pitch",
        round=1, home=True, status="scheduled", revision=0)])


def session():
    enc = lambda x: base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip("=")
    user = dict(id=USER, aud="authenticated", role="authenticated", email="owner@example.test",
                app_metadata={}, user_metadata={}, created_at="2026-11-09T00:00:00Z")
    jwt = enc(dict(alg="HS256", typ="JWT")) + "." + enc(
        dict(sub=USER, exp=int(time.time()) + 3600, aud="authenticated", role="authenticated")) + ".test"
    return dict(access_token=jwt, refresh_token="test", expires_in=3600,
                expires_at=int(time.time()) + 3600, token_type="bearer", user=user)


def club(id, name, slug, color, published, role="owner"):
    return dict(id=id, name=name, slug=slug, color=color, published=published, role=role)


def world(**changes):
    """One person's view. `mine` lists the ids of the clubs they belong to."""
    return dict(signed_in=True, operator=False, can_start=False, mine=[], invitations=[],
                old={}, calls=[], paused=False, founders=[], fail=False,
                career=dict(clubs=[], seasons=[], upcoming=[]),
                clubs=[club(MAUVE, "Mauve FC", "mauve-fc", "mauve", True)],
                data={MAUVE: snapshot(1, "Mauve FC", "Mauve Rivals")}) | changes


def open_world(browser, w, width=390):
    context = browser.new_context(viewport=dict(width=width, height=900), device_scale_factor=2)
    if w["signed_in"]:
        context.add_init_script(
            'try{localStorage.setItem("mauve-fc-auth",' + json.dumps(json.dumps(session())) + ")}catch{}")

    def handle(route):
        req = route.request
        path = req.url.split(API)[-1].split("?")[0]
        name = path.rsplit("/", 1)[-1]
        body = (req.post_data_json if req.post_data else None) or {}
        token = "contract" not in path and w["signed_in"]
        status, out = 200, None
        by_id = {c["id"]: c for c in w["clubs"]}
        asked = body.get("p_club_id")
        if req.method != "OPTIONS":
            w["calls"].append((name, body))
        if req.method == "OPTIONS":
            pass
        elif path == "/auth/v1/user":
            out = session()["user"] if token else dict(message="none")
            status = 200 if token else 401
        elif path == "/auth/v1/token":
            w["signed_in"] = True
            out = session()
        elif path == "/auth/v1/logout":
            w["signed_in"] = False
        elif name == "find_club":
            slug = body["p_slug"]
            slug = w["old"].get(slug, slug)
            found = next((c for c in w["clubs"] if c["slug"] == slug), None)
            if w["fail"]:
                status, out = 500, dict(message="down")
            elif found and (found["published"] or found["id"] in w["mine"]):
                out = {k: v for k, v in found.items() if k != "role"}
        elif name == "get_team_access":
            mine = asked in w["mine"]
            owner = mine and by_id[asked]["role"] == "owner"
            out = dict(member=mine, role=("captain" if owner else "player") if mine else None,
                       owner=owner, playerId=None, captainSeasonIds=[], teamSeasonIds=[],
                       ownerInvite=False, invitations=w["invitations"], operator=w["operator"],
                       canStartClub=w["can_start"],
                       clubs=[{**{k: v for k, v in by_id[i].items() if k != "role"},
                               "owner": by_id[i]["role"] == "owner"} for i in w["mine"]])
        elif name in ["get_public_club", "get_captain_club", "get_team_club", "get_member_player_profiles"]:
            allowed = asked in by_id and (asked in w["mine"] or
                                          (name == "get_public_club" and by_id[asked]["published"]))
            out = copy.deepcopy(w["data"].get(asked)) if allowed else dict(message="Club not found")
            if allowed and name == "get_team_club":
                out |= dict(rsvps=[], lineups=[])
            status = 200 if allowed else 404
        elif name == "create_club":
            if any(c["slug"] == body["p_slug"] for c in w["clubs"]):
                status, out = 400, dict(message="That link is already taken. Choose another.")
            else:
                w["clubs"].append(club(asked, body["p_name"], body["p_slug"], body["p_color"], False))
                w["data"][asked] = dict(players=[], seasons=[], roster=[], matches=[])
                w["mine"].append(asked)
                w["can_start"] = w["operator"]
                out = body["p_slug"]
        elif name == "update_club":
            target = by_id[asked]
            w["old"][target["slug"]] = body["p_slug"]
            target.update(name=body["p_name"], slug=body["p_slug"], color=body["p_color"])
        elif name == "set_club_published":
            by_id[asked]["published"] = body["p_published"]
        elif name == "answer_player_invite":
            if body["p_accept"]:
                w["mine"].append(asked)
            w["invitations"] = [i for i in w["invitations"] if i["clubId"] != asked]
        elif name == "get_my_career":
            status, out = (500, dict(message="down")) if w["fail"] else (200, w["career"])
        elif name == "get_site_admin":
            out = dict(importsPaused=w["paused"], invites=w["founders"])
        elif name == "set_imports_paused":
            w["paused"] = body["p_paused"]
        elif name == "player-invite":
            assert body["founder"] is True
            w["founders"].append(dict(email=body["email"], generation="g", expired=False))
            out = dict(link=BASE + "/login/", emailed=True)
        elif name == "cancel_club_founder_invite":
            w["founders"] = []
        elif name in ["get_lineup_posts", "match_drafts", "get_player_accounts", "get_player_directory"]:
            out = []
        elif name == "get_season_stats":
            out = dict(seasonId=body["p_season_id"], players=[], totals={})
        else:
            status, out = 404, dict(message="unexpected " + name)
        route.fulfill(status=status, content_type="application/json", body=json.dumps(out),
                      headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"})

    context.route(API + "/**", handle)
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text)
            if m.type == "error" and "Failed to load resource" not in m.text else None)
    return context, page


def fits(page):
    wide = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 0, f"page is {wide}px too wide"


def go(page, path):
    page.goto(BASE + path, wait_until="networkidle")


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
        penguins = lambda **k: club(PENGUINS, "Prospect Park Penguins", "penguins", "navy", **k)

        w = world(signed_in=False)
        context, page = open_world(browser, w)
        go(page, "/")
        expect(page.get_by_role("heading", name="Sunday Club", exact=True)).to_be_visible()
        expect(page.get_by_role("link", name="Sign in", exact=True)).to_be_visible()
        expect(page).to_have_title("Sunday Club")
        fits(page)
        page.screenshot(path=SHOTS / "clubs-front-390.png")
        page.get_by_role("link", name="See Mauve FC", exact=True).click()
        page.wait_for_url(BASE + "/mauve-fc/")
        expect(page.get_by_text("Mauve Rivals").first).to_be_visible()
        expect(page.get_by_role("combobox", name="Club", exact=True)).to_have_count(0)
        go(page, "/new/")
        expect(page.get_by_role("heading", name="You need an invitation.")).to_be_visible()
        print("PASS the front page welcomes visitors and Mauve FC opens from it", flush=True)

        for path in ["/no-such-club/", "/no-such-club/team/"]:
            go(page, path)
            expect(page.get_by_role("heading", name="We can’t show this club.")).to_be_visible()
        w["clubs"].append(penguins(published=False))
        w["data"][PENGUINS] = snapshot(2, "Penguins", "Iceberg FC")
        go(page, "/penguins/")
        expect(page.get_by_role("heading", name="We can’t show this club.")).to_be_visible()
        assert "Penguins" not in page.content() and "Iceberg" not in page.content()
        expect(page.get_by_role("link", name="Sign in", exact=True)).to_have_attribute("href", "/login/?club=penguins")
        w["fail"] = True
        go(page, "/penguins/")
        expect(page.get_by_role("heading", name="We couldn’t load the club.")).to_be_visible()
        w["fail"] = False
        w["clubs"][1]["published"] = True
        page.get_by_role("button", name="Try again").click()
        expect(page.get_by_text("Iceberg FC").first).to_be_visible()
        for path in ["/about/", "/mauve-fc/nope/", "/penguins/nope/"]:
            go(page, path)
            expect(page.get_by_role("heading", name="Page not found.")).to_be_visible()
        context.close()
        print("PASS unknown and private clubs look the same, and a failed lookup can be retried", flush=True)

        # A new owner: invited, no clubs yet.
        w = world(can_start=True)
        context, page = open_world(browser, w)
        go(page, "/")
        page.get_by_role("link", name="Start a club").click()
        page.get_by_label("Club name", exact=True).fill("Mauve FC")
        page.get_by_role("button", name="Create club").click()
        expect(page.get_by_role("alert").filter(has_text="already taken")).to_be_visible()
        page.get_by_label("Club name", exact=True).fill("Prospect Park Penguins")
        address = page.get_by_role("textbox", name="Club link", exact=True)
        expect(address).to_have_value("prospect-park-penguins")
        address.fill("penguins")
        page.get_by_label("Club name", exact=True).fill("Prospect Pk Penguins")
        expect(address).to_have_value("penguins")
        page.get_by_text("Teal", exact=True).click()
        fits(page)
        page.screenshot(path=SHOTS / "clubs-new-390.png", full_page=True)
        page.get_by_role("button", name="Create club").click()
        page.wait_for_url(BASE + "/penguins/captain/season/")
        expect(page.get_by_text("No seasons yet").first).to_be_visible()
        assert "Mauve" not in page.locator("body").inner_text(), page.locator("body").inner_text()
        assert page.evaluate("document.documentElement.dataset.club") == "teal"
        expect(page).to_have_title("Season settings · Prospect Pk Penguins")
        assert page.locator('link[rel="manifest"]').count() == 0
        page.screenshot(path=SHOTS / "clubs-first-season-390.png", full_page=True)
        w["data"][w["mine"][0]] = snapshot(2, "Penguins", "Iceberg FC")

        # Pages change without reloading, and Back works.
        page.set_viewport_size(dict(width=1280, height=900))
        go(page, "/penguins/")
        page.evaluate("window.sameLoad = true")
        nav = page.get_by_role("navigation", name="Main navigation")
        for name, path in [("Schedule", "schedule/"), ("Results", "results/"), ("Players", "players/"),
                           ("Stats", "stats/"), ("Team", "team/"), ("Home", "")]:
            nav.get_by_role("link", name=name, exact=True).click()
            page.wait_for_url(BASE + "/penguins/" + path)
            expect(nav.locator(".active")).to_have_text(name)
            expect(page.locator("main h1, main h2").first).to_be_visible()
            page.wait_for_timeout(300)
            assert "Mauve" not in page.locator("body").inner_text(), (name, page.locator("body").inner_text())
        page.go_back()
        page.wait_for_url(BASE + "/penguins/team/")
        expect(nav.locator(".active")).to_have_text("Team")
        assert page.evaluate("window.sameLoad") is True
        page.screenshot(path=SHOTS / "clubs-team-1280.png")
        go(page, "/penguins/")
        page.screenshot(path=SHOTS / "clubs-home-1280.png", full_page=True)
        print("PASS an invited person starts a club, and its pages open without a publish", flush=True)

        go(page, "/penguins/captain/club/")
        page.get_by_role("button", name="Make public").click()
        expect(page.get_by_role("button", name="Make private")).to_be_visible()
        assert w["clubs"][1]["published"] is True
        page.screenshot(path=SHOTS / "clubs-settings-1280.png", full_page=True)
        page.get_by_role("textbox", name="Club link", exact=True).fill("park-penguins")
        expect(page.get_by_text("sundayclub.app/penguins will still work")).to_be_visible()
        page.get_by_role("button", name="Save changes").click()
        page.wait_for_url(BASE + "/park-penguins/captain/club/")
        page.set_viewport_size(dict(width=390, height=900))
        fits(page)
        go(page, "/penguins/results/?match=m1")
        page.wait_for_url(BASE + "/park-penguins/results/?match=m1")
        print("PASS an owner publishes and renames a club, and its old links forward", flush=True)
        context.close()

        # Someone who plays in one club and owns another.
        w = world(mine=[MAUVE, PENGUINS], clubs=[
            club(MAUVE, "Mauve FC", "mauve-fc", "mauve", True), penguins(published=False, role="player")],
            data={MAUVE: snapshot(1, "Mauve FC", "Mauve Rivals"), PENGUINS: snapshot(2, "Penguins", "Iceberg FC")})
        context, page = open_world(browser, w)
        go(page, "/")
        expect(page.locator(".club-list li")).to_have_count(2)
        fits(page)
        page.screenshot(path=SHOTS / "clubs-list-390.png")
        page.get_by_role("link", name=re.compile("Mauve FC")).click()
        page.wait_for_url(BASE + "/mauve-fc/")
        menu = page.get_by_role("combobox", name="Club", exact=True)
        expect(menu).to_have_value(MAUVE)
        expect(page.locator(".club-switcher")).to_contain_text("Owner")
        expect(page.get_by_text("Mauve Rivals").first).to_be_visible()
        go(page, "/mauve-fc/captain/season/")
        expect(page.get_by_role("button", name=re.compile("season", re.I)).first).to_be_visible()
        w["calls"].clear()
        menu.select_option(PENGUINS)
        page.wait_for_url(BASE + "/penguins/")
        expect(page.get_by_text("Iceberg FC").first).to_be_visible()
        expect(page.locator(".club-switcher")).to_contain_text("Member")
        body = page.locator("body").inner_text()
        assert "Mauve Rivals" not in body and "Mauve FC season" not in body, body
        after = w["calls"][[n for n, _ in w["calls"]].index("find_club"):]
        assert all(b.get("p_club_id") != MAUVE for _, b in after), after
        fits(page)
        page.screenshot(path=SHOTS / "clubs-switcher-390.png")
        go(page, "/penguins/captain/")
        expect(page.get_by_text("doesn’t have captain access")).to_be_visible()
        page.get_by_role("combobox", name="Club", exact=True).select_option("")
        page.wait_for_url(BASE + "/?clubs")
        print("PASS switching clubs changes the role and never shows or asks for the last club", flush=True)

        # Losing access closes a private club at the next visit.
        w["mine"].remove(PENGUINS)
        go(page, "/penguins/team/")
        expect(page.get_by_role("heading", name="We can’t show this club.")).to_be_visible()
        go(page, "/")
        page.wait_for_url(BASE + "/mauve-fc/")
        print("PASS a removed member loses the club, and a single club opens straight away", flush=True)

        w["invitations"] = [dict(clubId=PENGUINS, clubName="Prospect Park Penguins", clubSlug="penguins",
                                 playerName="Test Player", invitedBy="Test Captain", generation="g")]
        go(page, "/")
        page.get_by_role("button", name="Join Prospect Park Penguins").click()
        page.wait_for_url(BASE + "/penguins/team/")
        context.close()
        print("PASS accepting an invitation opens that club", flush=True)

        # Sign-in returns to the club that asked.
        w = world(signed_in=False, mine=[MAUVE, PENGUINS], clubs=[
            club(MAUVE, "Mauve FC", "mauve-fc", "mauve", True), penguins(published=False)],
            data={MAUVE: snapshot(1, "Mauve FC", "Mauve Rivals"), PENGUINS: snapshot(2, "Penguins", "Iceberg FC")})
        for query, lands in [("?club=penguins", "/penguins/captain/"), ("", "/"),
                             ("?club=//evil.example", "/"), ("?match=m1", "/mauve-fc/team/?match=m1"),
                             ("?match=m1&club=penguins", "/penguins/team/?match=m1")]:
            w["signed_in"] = False
            context, page = open_world(browser, w)
            go(page, "/login/" + query)
            page.get_by_role("textbox", name="Email", exact=True).fill("owner@example.test")
            page.get_by_label("Password", exact=True).fill("a-good-test-password")
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.wait_for_url(BASE + lands)
            context.close()
        print("PASS sign-in opens the right club", flush=True)

        w = world(operator=True, can_start=True, mine=[MAUVE])
        context, page = open_world(browser, w)
        go(page, "/")
        page.wait_for_url(BASE + "/mauve-fc/")
        go(page, "/?clubs")
        page.get_by_label("Invite someone to start a club").fill("founder@example.test")
        page.get_by_role("button", name="Send invitation").click()
        expect(page.get_by_text("founder@example.test · Invited")).to_be_visible()
        fits(page)
        page.screenshot(path=SHOTS / "clubs-operator-390.png", full_page=True)
        page.get_by_role("button", name="Cancel", exact=True).click()
        expect(page.get_by_text("founder@example.test · Invited")).to_have_count(0)
        page.get_by_role("button", name="Pause all imports").click()
        expect(page.get_by_role("button", name="Resume imports")).to_be_visible()
        assert w["paused"] is True
        go(page, "/mauve-fc/captain/club/")
        expect(page.get_by_role("button", name="Make private")).to_have_count(0)
        print("PASS the operator invites a club and pauses imports", flush=True)
        context.close()
        browser.close()
        assert not errors, errors
