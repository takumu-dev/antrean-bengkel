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

/** The owner can do all that the front desk can do. */
export function isFrontDesk({ roles }: StaffMember): boolean {
  return roles.includes("front_desk") || roles.includes("owner");
}

export function canTakeJobs({ roles }: StaffMember): boolean {
  return roles.includes("mechanic");
}

/** The header of a request that says who sends it. The sign-in will replace it. */
export const staffIdHeader = "Staff-Id";
