import { seasonCalendar, type CalendarSnapshot } from "./calendar.ts";

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

Deno.serve(async (request: Request) => {
  const error = (message: string, status: number, headers?: HeadersInit) =>
    new Response(message, {
      status,
      headers: { "Cache-Control": "no-store", ...headers },
    });

  if (request.method !== "GET" && request.method !== "HEAD") {
    return error("Method not allowed", 405, { Allow: "GET, HEAD" });
  }
  const params = new URL(request.url).searchParams;
  const club = params.get("club") || "";
  const season = params.get("season") || "";
  if (!uuid.test(club) || !uuid.test(season)) {
    return error("A club and season are required", 400);
  }

  try {
    const origin = Deno.env.get("SUPABASE_URL");
    const key = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default
      || Deno.env.get("SUPABASE_ANON_KEY");
    if (!origin || !key) return error("Calendar temporarily unavailable", 503);

    // Calendar clients use this public read endpoint without a session. The
    // downstream request uses a publishable key and never forwards auth.
    const upstream = await fetch(`${origin}/rest/v1/rpc/get_public_club`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_club_id: club }),
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) return error("Calendar temporarily unavailable", 503);

    const body = seasonCalendar(await upstream.json() as CalendarSnapshot, season.toLowerCase());
    if (!body) return error("Season not found", 404);

    return new Response(request.method === "HEAD" ? null : body, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="season.ics"',
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch {
    return error("Calendar temporarily unavailable", 503);
  }
});
