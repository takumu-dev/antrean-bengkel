/** The five statuses of the glossary, and the end of a job that the shop does not complete. */
export type JobState =
  "waiting" | "in_repair" | "waiting_for_parts" | "ready" | "collected" | "cancelled";

/** In the order of the queue screen and the TV. */
export const openStates = ["ready", "in_repair", "waiting_for_parts", "waiting"] as const;

export type OpenState = (typeof openStates)[number];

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

export function isOpenState(status: JobState): status is OpenState {
  return openStates.some((openState) => openState === status);
}

/** Section 5.2 of the specification: the waiting jobs that must start before this job. */
export function numberInFront(job: Job, jobs: readonly Job[]): number {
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
