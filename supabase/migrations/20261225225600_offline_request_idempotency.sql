-- Allow a queued offline submission to be retried without creating duplicates.
alter table public.requests
  add column if not exists submission_id uuid;

create unique index if not exists requests_submission_id_unique
  on public.requests (submission_id)
  where submission_id is not null;
