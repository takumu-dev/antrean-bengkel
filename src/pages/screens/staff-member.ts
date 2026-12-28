export const staffRoles = ["owner", "front_desk", "mechanic"] as const;

export type StaffRole = (typeof staffRoles)[number];

export interface StaffMember {
  readonly id: number;
  readonly name: string;
  readonly roles: readonly StaffRole[];
  readonly accessStopped: boolean;
}

export function isStaffRole(value: unknown): value is StaffRole {
  return staffRoles.some((role) => role === value);
}
