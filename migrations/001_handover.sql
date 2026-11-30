create table if not exists employees (
  id text primary key,
  name text not null,
  email text not null unique,
  employee_number text not null,
  title text not null,
  department text not null,
  manager_id text references employees (id),
  hr boolean not null default false
);

insert into employees (id, name, email, employee_number, title, department, manager_id, hr)
values ('khalid', 'خالد', 'khalid@alfarisgrp.com', '1008', 'مدير تطوير تقنية المعلومات', 'تطوير تقنية المعلومات', null, false)
on conflict (id) do nothing;

insert into employees (id, name, email, employee_number, title, department, manager_id, hr)
values
  ('shahad', 'شهد', 'shahad@alfarisgrp.com', '1042', 'أخصائية الذكاء الاصطناعي والتطوير', 'تطوير تقنية المعلومات', 'khalid', false),
  ('noura', 'نورة', 'noura@alfarisgrp.com', '1104', 'مطورة نظم', 'تطوير تقنية المعلومات', 'khalid', false),
  ('fahad', 'فهد', 'fahad@alfarisgrp.com', '1211', 'أخصائي استقطاب', 'استقطاب المواهب', 'khalid', false),
  ('lama', 'لمى', 'lama@alfarisgrp.com', '1302', 'أخصائية موارد بشرية', 'الموارد البشرية', 'khalid', false),
  ('hind', 'هند', 'hind@alfarisgrp.com', '1301', 'مسؤولة عمليات الموارد البشرية', 'الموارد البشرية', 'khalid', true)
on conflict (id) do nothing;

create table if not exists leave_requests (
  id text primary key,
  token text not null unique,
  owner_sub text not null,
  requester_id text not null references employees (id),
  requester_name text not null,
  requester_email text not null,
  assignee_id text not null references employees (id),
  start_on text not null,
  end_on text not null,
  tasks text not null,
  leftover text not null,
  status text not null,
  reject_reason text,
  hr_note text,
  decided_at timestamptz,
  issued_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists leave_requests_requester_idx on leave_requests (requester_id);

create table if not exists mails (
  id text primary key,
  request_id text not null references leave_requests (id),
  to_email text not null,
  to_name text not null,
  subject text not null,
  body text not null,
  href text,
  delivery text not null default 'stored',
  created_at timestamptz not null default now()
);

create index if not exists mails_to_email_idx on mails (to_email);

create table if not exists sessions (
  id text primary key,
  employee_id text not null references employees (id),
  viewer_sub text not null,
  expires_at timestamptz not null
);

create index if not exists sessions_viewer_idx on sessions (viewer_sub);

create table if not exists login_attempts (
  viewer_sub text primary key,
  failures integer not null default 0,
  locked_until timestamptz
);
