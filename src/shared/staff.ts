export const staffRoles = ["owner", "front_desk", "mechanic"] as const;

export type StaffRole = (typeof staffRoles)[number];

export interface StaffMember {
  readonly id: number;
  readonly name: string;
  readonly roles: readonly StaffRole[];
}

export function isStaffRole(value: unknown): value is StaffRole {
  return staffRoles.some((role) => role === value);
}

/** The owner can do all that the front desk can do. */
export function canAddJobs({ roles }: StaffMember): boolean {
  return roles.includes("front_desk") || roles.includes("owner");
}

/** The header of a request that says who sends it. The sign-in will replace it. */
export const staffIdHeader = "Staff-Id";
