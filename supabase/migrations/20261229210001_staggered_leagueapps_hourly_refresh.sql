-- Replace the existing job in place. Each current season still refreshes about
-- once an hour, a couple of seasons every five minutes.
select cron.schedule('mauve-leagueapps-hourly','*/5 * * * *',$job$select private.dispatch_due_league_syncs();$job$);
