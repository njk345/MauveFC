import test from "node:test";
import assert from "node:assert/strict";

type Handler = (request: Request) => Response | Promise<Response>;
const currentSite = "https://sundayclub.app";
const legacySites = [
  "https://mauve-fc-club-prototype.njk345.chatgpt.site",
  "https://mauve-fc-club-prototype.deluxehill3.chatgpt.site",
];
const api = "https://project.example.test";

test("player invitations always open on the current club site", async (t) => {
  const previousDeno = Object.getOwnPropertyDescriptor(globalThis, "Deno");
  const previousFetch = globalThis.fetch;
  let handler: Handler | undefined;
  let inviteType = "invite";
  let redirects: (string | null)[] = [];
  const env: Record<string, string> = {
    SUPABASE_URL: api,
    SUPABASE_ANON_KEY: "synthetic-public-key",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-key",
  };
  Object.defineProperty(globalThis, "Deno", {
    configurable: true,
    value: {
      serve(callback: Handler) {
        handler = callback;
      },
      env: { get: (name: string) => env[name] },
    },
  });
  // Every service call is synthetic; an unexpected request fails the test.
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.origin, api);
    if (url.pathname === "/auth/v1/user")
      return Response.json({ id: "33333333-3333-4333-8333-333333333333" });
    if (url.pathname === "/rest/v1/rpc/prepare_player_invite")
      return Response.json({ type: inviteType, generation: "g" });
    if (url.pathname === "/auth/v1/admin/generate_link") {
      redirects.push(url.searchParams.get("redirect_to"));
      return Response.json({ id: "u", hashed_token: "synthetic-token" });
    }
    throw new Error(`Unexpected request: ${url.pathname}`);
  };
  async function invite(origin: string) {
    const response = await handler!(
      new Request("https://edge.example.test", {
        method: "POST",
        headers: { origin, authorization: "Bearer synthetic-session" },
        body: JSON.stringify({
          clubId: "11111111-1111-4111-8111-111111111111",
          playerId: "77777777-7777-4777-8777-777777777777",
          email: "player@example.test",
        }),
      }),
    );
    assert.equal(response.status, 200);
    return response.json();
  }
  try {
    await import(
      new URL("../supabase/functions/player-invite/index.ts", import.meta.url).href
    );
    assert.ok(handler);
    for (const type of ["invite", "recovery"])
      await t.test(`${type} links`, async () => {
        inviteType = type;
        for (const origin of [currentSite, ...legacySites]) {
          redirects = [];
          const { link } = await invite(origin);
          const url = new URL(link);
          assert.equal(url.origin, currentSite);
          assert.equal(url.pathname, "/login/");
          assert.equal(url.search, "", "the credential stays in the fragment");
          const fragment = new URLSearchParams(url.hash.slice(1));
          assert.equal(fragment.get("token_hash"), "synthetic-token");
          assert.equal(fragment.get("type"), type);
          assert.deepEqual(redirects, [`${currentSite}/login/`]);
        }
      });
    await t.test("existing accounts get a plain sign-in link", async () => {
      inviteType = "existing";
      redirects = [];
      assert.deepEqual(await invite(legacySites[0]), {
        link: `${currentSite}/login/`,
        existingAccount: true,
      });
      assert.deepEqual(redirects, [], "no credential is generated");
    });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousDeno) Object.defineProperty(globalThis, "Deno", previousDeno);
    else Reflect.deleteProperty(globalThis, "Deno");
  }
});
