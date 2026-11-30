alter table employees add column if not exists sign_in_email text;

create unique index if not exists employees_sign_in_email_key on employees (sign_in_email);

update employees
set sign_in_email = 'shahad0x66@gmail.com'
where id = 'shahad' and sign_in_email is null;
