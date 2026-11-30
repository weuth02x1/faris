alter table employees add column if not exists role text not null default 'employee';

update employees set role = 'owner' where id = 'khalid' and role = 'employee';
update employees set role = 'admin' where id in ('shahad', 'hind') and role = 'employee';

create table if not exists company_files (
  id text primary key,
  name text not null,
  body text not null,
  uploaded_by text references employees (id),
  created_at timestamptz not null default now()
);

insert into company_files (id, name, body, uploaded_by)
values
  (
    'hours',
    'ساعات الدوام',
    'الدوام في الفارس من الأحد إلى الخميس، من ٩ صباحًا إلى ٥ مساءً. الجمعة والسبت إجازة أسبوعية.',
    'khalid'
  ),
  (
    'leave-policy',
    'سياسة الإجازة والتسليم',
    'قبل الإجازة يسلّم الموظف مهامه لزميل موجود في دليل الموظفين. بعد موافقة المستلم تصدر الموارد البشرية النموذج النهائي.',
    'khalid'
  ),
  (
    'access',
    'صلاحيات الدخول',
    'من يقدر يدخل هو صاحب إيميل على نطاق alfarisgrp.com ومضاف في دليل الموظفين. المالك يضيف الأشخاص المعتمدين ويحدد الصلاحية مالك أو مشرف أو موظف. المشرف يضيف ملفات الشركة. الموظف يسأل فارس ويقدّم الطلبات.',
    'khalid'
  ),
  (
    'mail-policy',
    'بريد الشركة',
    'البريد الرسمي للموظف هو اسمه على نطاق alfarisgrp.com. الدخول برسائل من خارج هذا النطاق غير مقبول.',
    'khalid'
  )
on conflict (id) do nothing;
