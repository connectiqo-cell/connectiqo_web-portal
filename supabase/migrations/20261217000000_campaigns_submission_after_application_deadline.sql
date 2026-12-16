-- Submission deadline must not be before the application deadline — a
-- campaign can't ask creators to submit a video before they're even done
-- applying. The form already blocked this client-side, but nothing
-- stopped it at the database, which is the one place every write (direct
-- inserts, future admin tooling, etc.) actually has to pass through.
alter table public.campaigns
  add constraint campaigns_submission_after_application_deadline
  check (
    application_deadline is null
    or submission_deadline is null
    or submission_deadline >= application_deadline
  );
