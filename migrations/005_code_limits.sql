alter table email_codes add column if not exists attempts integer not null default 0;

create table if not exists code_sends (
  id text primary key,
  email text not null,
  created_at timestamptz not null default now()
);

create index if not exists code_sends_email_idx on code_sends (email, created_at);
