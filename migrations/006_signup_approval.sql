alter table employees add column if not exists approved boolean not null default true;

alter table login_attempts add column if not exists next_check_at timestamptz;

alter table code_sends add column if not exists source text not null default '';
