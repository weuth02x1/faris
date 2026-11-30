alter table employees add column if not exists role text not null default 'employee';

create table if not exists company_files (
  id text primary key,
  name text not null,
  body text not null,
  uploaded_by text references employees (id),
  created_at timestamptz not null default now()
);
