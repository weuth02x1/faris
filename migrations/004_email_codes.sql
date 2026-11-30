create table if not exists email_codes (
  id text primary key,
  email text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists email_codes_email_idx on email_codes (email);

create table if not exists code_sends (
  id text primary key,
  email text not null,
  created_at timestamptz not null default now()
);

create index if not exists code_sends_email_idx on code_sends (email, created_at);
