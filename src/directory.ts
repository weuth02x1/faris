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
  approved?: boolean;
};

/** الدليل الفعلي في قاعدة البيانات، مو في الملفات المنشورة. */
export const employees: Employee[] = [];

export const companyDomain = "alfarisgrp.com";

export function employeeById(id: string | null | undefined) {
  return employees.find((person) => person.id === id) ?? null;
}

export function hrEmployees() {
  return employees.filter((person) => person.hr);
}
