// "PAS Paesi": purchase requests of the country offices. The headquarters is country "IT" and is not listed here.
import type { Role } from "@/lib/domain/procedures";

export type CountryRole = Extract<Role, "BH" | "PM" | "LOG" | "CAR">;

/** Roles that can be given in a country (RAC and ADMIN of the headquarters are valid in every country). */
export const COUNTRY_ROLES: CountryRole[] = ["BH", "PM", "CAR", "LOG"];

export type Country = { code: string; name: string; currency: string; active: boolean };
