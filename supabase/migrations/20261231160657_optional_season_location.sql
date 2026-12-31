-- A season's location is only a map fallback for games that list a bare field
-- number, so creating a season no longer requires one. Everything else in the
-- function, including its permissions, stays exactly as deployed.
do $migration$
declare
 definition text:=pg_get_functiondef('private.create_club_season(uuid,jsonb,uuid)'::regprocedure);
 required constant text:=$$length(btrim(coalesce(p_input->>'location',''))) not between 1 and 150 then raise exception 'Enter the league name and location'$$;
 optional constant text:=$$length(btrim(coalesce(p_input->>'location','')))>150 then raise exception 'Enter the league name, and keep the location under 150 characters'$$;
begin
 if strpos(definition,required)=0 then raise exception 'create_club_season has changed; review this migration';end if;
 execute replace(definition,required,optional);
end;$migration$;
