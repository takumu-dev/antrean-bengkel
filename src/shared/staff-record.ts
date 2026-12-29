import type { StaffJob } from "./job.ts";
import { isOwner, type StaffMember, type StaffRole } from "./staff.ts";

/** A job that still needs a mechanic who has no access any more. */
export type JobToMove = Omit<StaffJob, "version">;

/** What the owner sees of a person. */
export interface StaffRecord extends StaffMember {
  /** The person has no PIN and no sign-in. */
  readonly accessStopped: boolean;
  /** The name is not in the lists of active staff any more. */
  readonly isRemoved: boolean;
  /**
   * In queue order. It is empty for a person who has access. A removal is complete when no job is
   * left.
   */
  readonly jobsToMove: readonly JobToMove[];
}

/** After a complete removal, the owner does not see the person any more. */
export function isRemovalComplete({ isRemoved, jobsToMove }: StaffRecord): boolean {
  return isRemoved && jobsToMove.length === 0;
}

/** The shop always keeps one owner who can sign in. */
export function isLastOwner(
  member: StaffRecord,
  staff: readonly Pick<StaffRecord, "id" | "roles" | "accessStopped">[],
): boolean {
  const owners = staff.filter((other) => isOwner(other) && !other.accessStopped);
  return owners.length === 1 && owners[0]?.id === member.id;
}

/** The data of a new staff member, as the page of the owner sends it to the server. */
export interface NewStaffMember {
  readonly name: string;
  readonly roles: readonly StaffRole[];
  readonly pin: string;
  /** The phone makes this number. The server does the same request one time only. */
  readonly requestNumber: string;
  /** Earlier tries of the same form with a different text. The phone does not know if they are saved. */
  readonly earlierRequestNumbers: readonly string[];
}
