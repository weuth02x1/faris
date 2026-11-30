import { companyDomain, type Role } from "../src/directory";

const domain = companyDomain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const emailPattern = new RegExp(`^[a-z0-9._+-]+@${domain}$`);

export function roleOf(value: unknown): Role {
  return value === "owner" || value === "admin" ? value : "employee";
}

export function companyEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return emailPattern.test(email) ? email : null;
}

export function canManagePeople(role: Role) {
  return role === "owner";
}

export function canManageFiles(role: Role) {
  return role === "owner" || role === "admin";
}
