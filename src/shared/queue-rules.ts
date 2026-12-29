import type { JobState } from "./job.ts";

/** The part of a job that gives its place in the queue. */
export interface Place {
  /** A higher number has a later place in the queue order. */
  readonly id: number;
  readonly status: JobState;
  readonly namedMechanic: { readonly id: number } | null;
}

/** The part of a job that says who works on it. */
export interface Work {
  readonly status: JobState;
  readonly repairMechanic: { readonly id: number } | null;
}

/**
 * Section 5.2 of the specification: the older waiting jobs that can make this job wait longer. Without
 * a named mechanic, these are all older jobs, because each mechanic can have their own older jobs. The
 * number can be too high, because a mechanic with no older job of their own can take this job first. A
 * job that does not wait has no number in front.
 */
export function numberInFront(job: Place, jobs: readonly Place[]): number | null {
  if (job.status !== "waiting") return null;
  return jobs.filter(
    (other) =>
      other.status === "waiting" &&
      other.id < job.id &&
      (job.namedMechanic === null ||
        other.namedMechanic === null ||
        other.namedMechanic.id === job.namedMechanic.id),
  ).length;
}

/** The jobs that this mechanic does now. A job that waits for parts is not one, because they are free. */
export function jobsInRepairOf<Job extends Work>(
  mechanicId: number,
  jobs: readonly Job[],
): readonly Job[] {
  return jobs.filter(
    ({ status, repairMechanic }) => status === "in_repair" && repairMechanic?.id === mechanicId,
  );
}

/**
 * The waiting jobs that this mechanic can take, in queue order. "Take next" gives the first one. The
 * server has the same rule in SQL, because two mechanics can press at the same time.
 */
export function jobsToTake<Job extends Place>(
  mechanicId: number,
  jobs: readonly Job[],
): readonly Job[] {
  return jobs
    .filter(
      ({ status, namedMechanic }) =>
        status === "waiting" && (namedMechanic === null || namedMechanic.id === mechanicId),
    )
    .sort((first, second) => first.id - second.id);
}

export type MechanicField = "namedMechanic" | "repairMechanic";

/**
 * The mechanic whom the job needs in this status. The queue rule uses the named mechanic, and the
 * report uses the repair mechanic. After the repair, nobody can change the mechanic any more.
 */
export function neededMechanic(status: JobState): MechanicField | undefined {
  switch (status) {
    case "waiting":
      return "namedMechanic";
    case "in_repair":
    case "waiting_for_parts":
      return "repairMechanic";
    case "ready":
    case "collected":
    case "cancelled":
      return undefined;
  }
}

/**
 * Section 6.2 of the specification: a job that another mechanic must get if this mechanic has no
 * access any more. A ready job keeps its mechanic, because the repair is done.
 */
export function needsMechanic(job: Place & Work, mechanicId: number): boolean {
  const needed = neededMechanic(job.status);
  return needed !== undefined && job[needed]?.id === mechanicId;
}
