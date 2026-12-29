import test from "node:test";
import assert from "node:assert/strict";
import { clubHref, clubPagePath, clubSlugIn, setCurrentClub } from "../src/lib/club-path";

test("page links open inside the club and keep their query", () => {
  assert.equal(clubHref("/"), "/mauve-fc/");
  assert.equal(clubHref("/results/?match=m1"), "/mauve-fc/results/?match=m1");
});
test("sign-in, page sections and outside links stay as they are", () => {
  for (const href of ["/login/", "/login/?match=m1", "#stats", "//cdn.example.test/a", "https://example.test/"])
    assert.equal(clubHref(href), href);
});
test("the page path leaves out only the club", () => {
  assert.equal(clubPagePath("/mauve-fc/captain/season/"), "/captain/season/");
  assert.equal(clubPagePath("/mauve-fc/"), "/");
  assert.equal(clubPagePath("/mauve-fc"), "/");
  assert.equal(clubPagePath("/login/"), "/login/");
  assert.equal(clubPagePath("/mauve-fc-reserves/team/"), "/team/");
});
test("shared pages and odd addresses don't name a club", () => {
  for (const path of ["/", "/login/", "/new/", "/players/me/", "/_not-found/", "/a b/", "/a--b/"])
    assert.equal(clubSlugIn(path), null, path);
  assert.equal(clubSlugIn("/Penguins/team/"), "penguins");
});
test("links follow the open club, and sign-in returns to it", () => {
  setCurrentClub({ name: "Penguins", slug: "penguins" });
  assert.equal(clubHref("/stats/"), "/penguins/stats/");
  assert.equal(clubHref("/login/"), "/login/?club=penguins");
  assert.equal(clubHref("/login/?match=m1"), "/login/?match=m1&club=penguins");
  setCurrentClub({ name: "Mauve FC", slug: "mauve-fc" });
  assert.equal(clubHref("/login/"), "/login/");
});
