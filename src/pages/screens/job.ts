import type { JobState } from "../../shared/job.ts";
import type { StaffName } from "../../shared/staff.ts";

export interface JobEvent {
  readonly time: Date;
  readonly staffName: string;
  /** A new state, or a different change. */
  readonly change: JobState | "added" | "corrected";
}

/** The data that a person types for a job. */
export interface JobInput {
  readonly plate: string;
  readonly customerName: string;
  readonly problem: string;
  readonly namedMechanic: StaffName | null;
}

export interface Job extends Omit<JobInput, "customerName"> {
  /** A higher number has a later place in the queue order. */
  readonly id: number;
  /** `null` after the deletion of the name. */
  readonly customerName: string | null;
  readonly status: JobState;
  readonly repairMechanic: StaffName | null;
  readonly readyTime: Date | null;
  readonly closingTime: Date | null;
  /** The oldest event is first. */
  readonly history: readonly JobEvent[];
}
