import type { JobState } from "../../shared/job.ts";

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
  readonly namedMechanic: string | null;
}

export interface Job extends Omit<JobInput, "customerName"> {
  /** A higher number has a later place in the queue order. */
  readonly id: number;
  /** `null` after the deletion of the name. */
  readonly customerName: string | null;
  readonly status: JobState;
  readonly repairMechanic: string | null;
  readonly readyTime: Date | null;
  readonly closingTime: Date | null;
  /** The oldest event is first. */
  readonly history: readonly JobEvent[];
}

/** The part of a job that gives its place in the queue. */
type Place = Pick<Job, "id" | "status" | "namedMechanic">;

/** Section 5.2 of the specification: the waiting jobs that must start before this job. */
export function numberInFront(job: Place, jobs: readonly Place[]): number {
  return jobs.filter(
    (other) =>
      other.status === "waiting" &&
      other.id < job.id &&
      (other.namedMechanic === null || other.namedMechanic === job.namedMechanic),
  ).length;
}

/** The waiting jobs that this mechanic can take, in queue order. "Take next" gives the first one. */
export function jobsToTake(mechanic: string, jobs: readonly Job[]): readonly Job[] {
  return jobs
    .filter(
      (job) =>
        job.status === "waiting" && (job.namedMechanic === null || job.namedMechanic === mechanic),
    )
    .sort((first, second) => first.id - second.id);
}
