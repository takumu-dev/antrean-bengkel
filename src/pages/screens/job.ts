import type { HistoryChange, JobState } from "../../shared/job.ts";
import type { StaffName } from "../../shared/staff.ts";

export interface JobEvent {
  readonly time: Date;
  readonly staffName: string;
  readonly change: HistoryChange;
  /** The new mechanic after a change of the mechanic. `null` is "no named mechanic". */
  readonly mechanicName: string | null;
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

/** The jobs that the mechanic still has in repair. Empty if the app does not ask about them. */
export type JobsToAskAbout = readonly Pick<Job, "plate">[];
