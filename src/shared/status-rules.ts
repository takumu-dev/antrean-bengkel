import type { JobState, StatusChange } from "./job.ts";
import type { Work } from "./queue-rules.ts";
import { dayOf } from "./shop-day.ts";

/** The front desk can correct "collected" for this time. Then the job is final. */
export const correctionTimeMs = 24 * 60 * 60 * 1000;

interface Person {
  readonly id: number;
  readonly isFrontDesk: boolean;
}

/**
 * The normal changes of section 5.1 of the specification that this person can make, the most usual one
 * first. "Take next", the cancellation, the return and the corrections are not here, because each has
 * its own rule.
 */
export function permittedChanges(
  { status, repairMechanic }: Work,
  { id, isFrontDesk }: Person,
): readonly StatusChange[] {
  const isRepairMechanic = repairMechanic?.id === id;
  switch (status) {
    case "in_repair":
      return isRepairMechanic || isFrontDesk ? ["ready", "waiting_for_parts"] : [];
    case "waiting_for_parts":
      return isRepairMechanic || isFrontDesk ? ["in_repair"] : [];
    case "ready":
      return [
        ...(isFrontDesk ? (["collected"] as const) : []),
        ...(isRepairMechanic ? (["ready_undone"] as const) : []),
      ];
    case "waiting":
    case "collected":
    case "cancelled":
      return [];
  }
}

/**
 * Section 5.3 of the specification: a mechanic who continues a job gets a question if they have a
 * different job in repair. The front desk gets no question, because it does not do the repair.
 */
export function needsQuestion(
  change: StatusChange,
  { repairMechanic }: Pick<Work, "repairMechanic">,
  staffId: number,
): boolean {
  return change === "in_repair" && repairMechanic?.id === staffId;
}

interface ClosedJob {
  readonly status: JobState;
  /** `null` for an open job. */
  readonly closingTime: Date | null;
}

/**
 * Section 5.1 of the specification: the front desk can open a cancelled job again on the same day of
 * the shop, and a collected job for 24 hours.
 */
export function canReturn({ status, closingTime }: ClosedJob, now: Date): boolean {
  if (closingTime === null) return false;
  if (status === "cancelled") return dayOf(closingTime) === dayOf(now);
  return status === "collected" && now.getTime() - closingTime.getTime() < correctionTimeMs;
}

export function statusAfter(change: StatusChange): JobState {
  return change === "ready_undone" ? "in_repair" : change;
}
