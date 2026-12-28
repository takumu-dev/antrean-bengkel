import type { StaffMember as SharedStaffMember } from "../../shared/staff.ts";

export interface StaffMember extends SharedStaffMember {
  readonly accessStopped: boolean;
}
