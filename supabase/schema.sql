create table if not exists shared_employees (
  id text primary key,
  email text not null unique,
  name text not null,
  name_en text not null default '',
  employee_number text not null default '',
  title text not null default '',
  title_en text not null default '',
  department text not null default '',
  department_en text not null default '',
  section text not null default '',
  section_en text not null default '',
  branch_id text not null default '',
  manager_id text,
  hr boolean not null default false,
  role text not null default 'employee',
  approved boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists shared_requests (
  id text primary key,
  source text not null check (source in ('faris', 'handover')),
  status text not null,
  requester_email text not null default '',
  document jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists shared_requests_source_idx on shared_requests (source, updated_at desc);

alter table shared_employees enable row level security;
alter table shared_requests enable row level security;

drop policy if exists shared_employees_app on shared_employees;
drop policy if exists shared_requests_app on shared_requests;

revoke all on shared_employees from public, anon, authenticated;
revoke all on shared_requests from public, anon, authenticated;
