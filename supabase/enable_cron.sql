-- Optional. Run as the project owner after enabling Cron on this Supabase project.
select cron.schedule('personal-agent-due', '* * * * *', 'select private.pa_due(null::uuid)');
-- To stop scheduling, run the following separately without the comment marker.
-- select cron.unschedule('personal-agent-due');
