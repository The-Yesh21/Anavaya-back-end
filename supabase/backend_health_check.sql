-- Run as the Supabase database administrator. No case access or API key needed.
-- This is a free, best-effort warm-up; Render quotas and restarts still apply.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- A stable name makes reapplying this script update the job instead of duplicating it.
select cron.schedule(
  'anavaya-backend-health',
  '*/5 * * * *',
  $job$
    select net.http_get(
      url := 'https://anavaya-api.onrender.com/healthz',
      headers := '{"User-Agent":"Anavaya-Supabase-Healthcheck/1.0"}'::jsonb,
      timeout_milliseconds := 90000
    );
  $job$
);

-- Inspect configuration:
-- select jobid, jobname, schedule, active from cron.job
-- where jobname = 'anavaya-backend-health';
-- Inspect recent SQL runs (success means queued, not HTTP success):
-- select d.start_time, d.status, d.return_message from cron.job_run_details d
-- join cron.job j using (jobid) where j.jobname = 'anavaya-backend-health'
-- order by d.start_time desc limit 10;
-- Inspect recent HTTP results (this job sends no credentials or case data):
-- select id, status_code, timed_out, error_msg, created from net._http_response
-- order by created desc limit 10;
-- Pause without removing the job:
-- select cron.alter_job(jobid, active := false) from cron.job
-- where jobname = 'anavaya-backend-health';
