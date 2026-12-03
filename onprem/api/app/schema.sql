create table if not exists employees (
  id text primary key,
  email text not null unique,
  name text not null,
  employee_number text not null,
  title text not null default '',
  department text not null default '',
  section text not null default '',
  branch_id text not null default '',
  manager_id text references employees (id),
  role text not null check (role in ('employee', 'manager', 'hr', 'owner')),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists requests (
  id text primary key,
  kind text not null check (kind in ('leave', 'clearance', 'salary')),
  requester_id text not null references employees (id),
  assignee_id text references employees (id),
  status text not null check (status in ('draft', 'pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled')),
  details jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists requests_requester_idx on requests (requester_id, created_at desc);
create index if not exists requests_assignee_idx on requests (assignee_id, status);

create table if not exists approvals (
  id text primary key,
  request_id text not null references requests (id),
  actor_id text not null references employees (id),
  step text not null,
  decision text not null check (decision in ('approved', 'rejected')),
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists audit_log (
  id text primary key,
  actor_id text references employees (id),
  action text not null,
  entity text not null,
  entity_id text not null default '',
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists audit_log_created_idx on audit_log (created_at desc);

create table if not exists sessions (
  token text primary key,
  employee_id text not null references employees (id),
  expires_at timestamptz not null
);

create table if not exists messages (
  id text primary key,
  employee_id text not null references employees (id),
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
