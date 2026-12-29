"""Club addresses and links from before clubs had them, with synthetic services."""

from playwright.sync_api import expect, sync_playwright

from stats_view_browser import BASE, M, errors, ids, new_context

CLUB = BASE + "/mauve-fc"

if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"]
        )
        context, page, _, _ = new_context(browser, None, 390)

        for old in [
            "/schedule/", "/results/?match=" + M, "/players/",
            "/players/profile/?id=" + ids[0], "/players/me/", "/stats/",
            "/team/?match=" + M + "&view=report", "/install/",
            "/captain/?match=" + M, "/captain/access/", "/captain/fixtures/",
            "/captain/roster/", "/captain/season/", "/captain/stats/?match=" + M,
        ]:
            page.goto(BASE + old, wait_until="networkidle")
            page.wait_for_url(CLUB + old)
            expect(page.get_by_text("Opening Mauve FC…")).to_have_count(0)
        print("PASS old links open the same page, match and player inside the club", flush=True)

        page.goto("about:blank")
        page.goto(BASE + "/results/", wait_until="networkidle")
        page.wait_for_url(CLUB + "/results/")
        page.go_back()
        assert page.url == "about:blank", page.url
        print("PASS Back leaves a forwarded link instead of returning to it", flush=True)

        page.set_viewport_size(dict(width=1280, height=900))
        page.goto(CLUB + "/", wait_until="networkidle")
        nav = page.get_by_role("navigation", name="Main navigation")
        for name, path in [("Schedule", "/schedule/"), ("Results", "/results/"),
                           ("Players", "/players/"), ("Stats", "/stats/"),
                           ("Team", "/team/"), ("Home", "/")]:
            nav.get_by_role("link", name=name, exact=True).click()
            page.wait_for_url(CLUB + path)
            expect(nav.locator(".active")).to_have_text(name)
        for href in page.locator("a[href^='/']").evaluate_all(
            "links => links.map(link => link.getAttribute('href'))"
        ):
            assert href.startswith(("/mauve-fc/", "/login/")) or href == "/?clubs", href
        print("PASS navigation stays inside the club and marks the current page", flush=True)
        assert not errors, errors
        context.close()
        browser.close()
