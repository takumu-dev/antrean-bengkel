export const staffRoles = ["owner", "front_desk", "mechanic"] as const;

export type StaffRole = (typeof staffRoles)[number];

/** Two people can have the same name when one of them is removed, so the number says who it is. */
export interface StaffName {
  readonly id: number;
  readonly name: string;
}

export interface StaffMember extends StaffName {
  readonly roles: readonly StaffRole[];
}

export function isStaffRole(value: unknown): value is StaffRole {
  return staffRoles.some((role) => role === value);
}

export function isOwner({ roles }: Pick<StaffMember, "roles">): boolean {
  return roles.includes("owner");
}

/** The owner can do all that the front desk can do. */
export function isFrontDesk({ roles }: StaffMember): boolean {
  return roles.includes("front_desk") || isOwner({ roles });
}

export function canTakeJobs({ roles }: StaffMember): boolean {
  return roles.includes("mechanic");
}

/** The data of the sign-in page. */
export interface SignInRequest {
  readonly name: string;
  readonly pin: string;
}

/** The data of the page for the first owner, or for an owner who lost the PIN. */
export interface SetupRequest extends SignInRequest {
  readonly code: string;
}

export const longestStaffName = 100;

/** People do not see a difference between one space and two. */
export function normalizeName(typed: string): string {
  return typed.normalize("NFC").trim().replace(/\s+/g, " ");
}

/**
 * The header of a change that says which person the page shows. All tabs of a browser have the same
 * sign-in, so after a new sign-in in one tab, another tab can still show the person before.
 */
export const staffIdHeader = "Staff-Id";
