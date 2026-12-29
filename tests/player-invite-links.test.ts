import test from "node:test";
import assert from "node:assert/strict";

type Handler = (request: Request) => Response | Promise<Response>;
const currentSite = "https://sundayclub.app";
const legacySites = [
  "https://mauve-fc-club-prototype.njk345.chatgpt.site",
  "https://mauve-fc-club-prototype.deluxehill3.chatgpt.site",
];
const api = "https://project.example.test";
const account = "44444444-4444-4444-8444-444444444444";

test("player invitations are emailed, never handed to the captain", async (t) => {
  const previousDeno = Object.getOwnPropertyDescriptor(globalThis, "Deno");
  const previousFetch = globalThis.fetch;
  let handler: Handler | undefined;
  let inviteType = "invite";
  let sent: unknown[] = [];
  let renamed: unknown[] = [];
  let cancelled = 0;
  let mailWorks = true;
  let operator = true;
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
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.origin, api);
    if (url.pathname === "/auth/v1/user")
      return Response.json({ id: "33333333-3333-4333-8333-333333333333" });
    if (url.pathname === "/rest/v1/rpc/prepare_club_founder_invite")
      return operator
        ? Response.json({ type: "invite", generation: "f", accountId: null })
        : Response.json(
            { code: "42501", message: "Only the site operator can do this" },
            { status: 403 },
          );
    if (url.pathname === "/rest/v1/rpc/prepare_player_invite")
      return Response.json({
        type: inviteType,
        generation: "g",
        clubName: "Club A",
        accountId: inviteType === "recovery" ? account : null,
      });
    if (url.pathname === "/rest/v1/rpc/cancel_player_invite") {
      cancelled++;
      return Response.json(null);
    }
    if (url.pathname === `/auth/v1/admin/users/${account}`) {
      renamed.push(JSON.parse(String(init?.body)));
      return Response.json({ id: account });
    }
    if (url.pathname === "/auth/v1/invite") {
      if (!mailWorks)
        return Response.json({ msg: "email rate limit exceeded" }, { status: 429 });
      sent.push([
        JSON.parse(String(init?.body)),
        url.searchParams.get("redirect_to"),
      ]);
      return Response.json({ id: account });
    }
    throw new Error(`Unexpected request: ${url.pathname}`);
  };
  async function invite(origin: string, status = 200, founder = false) {
    const response = await handler!(
      new Request("https://edge.example.test", {
        method: "POST",
        headers: { origin, authorization: "Bearer synthetic-session" },
        body: JSON.stringify({
          ...(founder
            ? { founder }
            : {
                clubId: "11111111-1111-4111-8111-111111111111",
                playerId: "77777777-7777-4777-8777-777777777777",
              }),
          email: " Player@example.test ",
        }),
      }),
    );
    assert.equal(response.status, status);
    return response.json();
  }
  try {
    await import(
      new URL("../supabase/functions/player-invite/index.ts", import.meta.url).href
    );
    assert.ok(handler);
    for (const type of ["invite", "recovery"])
      await t.test(`${type}: emails the player and returns no credential`, async () => {
        inviteType = type;
        for (const origin of [currentSite, ...legacySites]) {
          sent = [];
          renamed = [];
          assert.deepEqual(await invite(origin), {
            link: `${currentSite}/login/`,
            emailed: true,
          });
          assert.deepEqual(sent, [
            [
              { email: "player@example.test", data: { club: "Club A", founder: false } },
              `${currentSite}/login/`,
            ],
          ]);
          assert.deepEqual(
            renamed,
            type === "recovery" ? [{ user_metadata: { club: "Club A", founder: false } }] : [],
            "an unused account's email names the club inviting it now",
          );
        }
      });
    await t.test("a failed email withdraws the invitation", async () => {
      inviteType = "invite";
      mailWorks = false;
      const { error } = await invite(currentSite, 502);
      assert.match(error, /could not be sent/);
      assert.equal(cancelled, 1);
      mailWorks = true;
    });
    await t.test("the operator can invite someone to start a club", async () => {
      sent = [];
      await invite(currentSite, 200, true);
      assert.deepEqual(sent, [
        [
          { email: "player@example.test", data: { club: null, founder: true } },
          `${currentSite}/login/`,
        ],
      ]);
      operator = false;
      sent = [];
      assert.match((await invite(currentSite, 403, true)).error, /site operator/);
      assert.deepEqual(sent, []);
    });
    await t.test("existing accounts get a plain sign-in link", async () => {
      inviteType = "existing";
      sent = [];
      assert.deepEqual(await invite(legacySites[0]), {
        link: `${currentSite}/login/`,
        existingAccount: true,
      });
      assert.deepEqual(sent, [], "no email is sent");
    });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousDeno) Object.defineProperty(globalThis, "Deno", previousDeno);
    else Reflect.deleteProperty(globalThis, "Deno");
  }
});
