import type { JobState, StatusChange } from "./job.ts";

interface Repair {
  readonly status: JobState;
  readonly repairMechanic: { readonly id: number } | null;
}

interface Person {
  readonly id: number;
  readonly isFrontDesk: boolean;
}

/**
 * The normal changes of section 5.1 of the specification that this person can make, the most usual one
 * first. "Take next" and the cancellation are not here, because each has its own rule.
 */
export function permittedChanges(
  { status, repairMechanic }: Repair,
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

export function statusAfter(change: StatusChange): JobState {
  return change === "ready_undone" ? "in_repair" : change;
}
