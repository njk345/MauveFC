import { createClient } from "@supabase/supabase-js";

// Invitation emails and sign-in links open here. Previous addresses stay allowed for open tabs.
const site = "https://sundayclub.app";
const allowedOrigins = new Set([
  site,
  "https://mauve-fc-club-prototype.njk345.chatgpt.site",
  "https://mauve-fc-club-prototype.deluxehill3.chatgpt.site",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3000",
]);
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  const cors = {
    "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : site,
    Vary: "Origin",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
  };
  const response = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: cors });
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST")
    return response({ error: "Method not allowed" }, 405);
  if (origin && !allowedOrigins.has(origin))
    return response({ error: "Origin not allowed" }, 403);
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer "))
    return response({ error: "Sign in required" }, 401);
  const publishable =
    JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default ||
    Deno.env.get("SUPABASE_ANON_KEY")!;
  const caller = createClient(Deno.env.get("SUPABASE_URL")!, publishable, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error: authError,
  } = await caller.auth.getUser(authorization.slice(7));
  if (authError || !user) return response({ error: "Sign in required" }, 401);
  // Captains invite players. The site operator invites people to start a club.
  let body: { email: string; founder?: boolean; clubId?: string; playerId?: string };
  try {
    const raw = await req.text();
    if (raw.length > 2000) throw new Error();
    body = JSON.parse(raw);
    if (
      typeof body.email !== "string" ||
      (body.founder !== true &&
        (typeof body.clubId !== "string" || typeof body.playerId !== "string"))
    )
      throw new Error();
  } catch {
    return response({ error: "Invalid invitation request" }, 400);
  }
  const founder = body.founder === true;
  const { data: invite, error: prepareError } = founder
    ? await caller.rpc("prepare_club_founder_invite", { p_email: body.email })
    : await caller.rpc("prepare_player_invite", {
        p_club_id: body.clubId,
        p_player_id: body.playerId,
        p_email: body.email,
      });
  if (prepareError)
    return response(
      {
        error:
          prepareError.code === "42501" && !founder
            ? "Captain access required"
            : prepareError.message,
      },
      prepareError.code === "42501" ? 403 : 400,
    );
  // People who already use the site sign in normally, then accept there. A
  // captain never receives a credential for anyone's account.
  if (invite.type === "existing")
    return response({ link: site + "/login/", existingAccount: true });
  try {
    const secret =
      JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default ||
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // The email goes only to the invited address, so opening it proves the
    // address is theirs. Signing in joins nothing: they still accept the club.
    const details = { club: founder ? null : invite.clubName, founder };
    if (invite.accountId) {
      // Supabase ignores new details when it invites an unused account again.
      const { error } = await admin.auth.admin.updateUserById(invite.accountId, {
        user_metadata: details,
      });
      if (error) throw error;
    }
    const { error } = await admin.auth.admin.inviteUserByEmail(
      body.email.trim().toLowerCase(),
      { redirectTo: site + "/login/", data: details },
    );
    if (error) throw error;
    return response({ link: site + "/login/", emailed: true });
  } catch {
    if (founder)
      await caller.rpc("cancel_club_founder_invite", {
        p_email: body.email,
        p_generation: invite.generation,
      });
    else
      await caller.rpc("cancel_player_invite", {
        p_club_id: body.clubId,
        p_player_id: body.playerId,
        p_generation: invite.generation,
      });
    return response(
      {
        error:
          "The invitation email could not be sent, so nobody was invited. Wait a few minutes and try again.",
      },
      502,
    );
  }
});
