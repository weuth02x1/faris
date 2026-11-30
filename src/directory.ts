export type Role = "owner" | "admin" | "employee";

export type Employee = {
  id: string;
  name: string;
  email: string;
  employeeNumber: string;
  title: string;
  department: string;
  managerId: string | null;
  hr?: boolean;
  role?: Role;
};

/** دليل تجريبي داخل المشروع. الإيميلات على نطاق الفارس، وليست حسابات حقيقية. */
export const employees: Employee[] = [
  {
    id: "khalid",
    name: "خالد",
    email: "khalid@alfarisgrp.com",
    employeeNumber: "1008",
    title: "مدير تطوير تقنية المعلومات",
    department: "تطوير تقنية المعلومات",
    managerId: null,
  },
  {
    id: "shahad",
    name: "شهد",
    email: "shahad@alfarisgrp.com",
    employeeNumber: "1042",
    title: "أخصائية الذكاء الاصطناعي والتطوير",
    department: "تطوير تقنية المعلومات",
    managerId: "khalid",
  },
  {
    id: "noura",
    name: "نورة",
    email: "noura@alfarisgrp.com",
    employeeNumber: "1104",
    title: "مطورة نظم",
    department: "تطوير تقنية المعلومات",
    managerId: "khalid",
  },
  {
    id: "fahad",
    name: "فهد",
    email: "fahad@alfarisgrp.com",
    employeeNumber: "1211",
    title: "أخصائي استقطاب",
    department: "استقطاب المواهب",
    managerId: "khalid",
  },
  {
    id: "lama",
    name: "لمى",
    email: "lama@alfarisgrp.com",
    employeeNumber: "1302",
    title: "أخصائية موارد بشرية",
    department: "الموارد البشرية",
    managerId: "khalid",
  },
  {
    id: "hind",
    name: "هند",
    email: "hind@alfarisgrp.com",
    employeeNumber: "1301",
    title: "مسؤولة عمليات الموارد البشرية",
    department: "الموارد البشرية",
    managerId: "khalid",
    hr: true,
  },
];

export const requesterId = "shahad";
export const companyDomain = "alfarisgrp.com";

export function employeeById(id: string | null | undefined) {
  return employees.find((person) => person.id === id) ?? null;
}

export function hrEmployees() {
  return employees.filter((person) => person.hr);
}
