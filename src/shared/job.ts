import type { StaffName } from "./staff.ts";

/** In the order of the queue screen and the TV. */
export const openStates = ["ready", "in_repair", "waiting_for_parts", "waiting"] as const;

export type OpenState = (typeof openStates)[number];

/** The five statuses of the glossary, and the end of a job that the shop does not complete. */
export type JobState = OpenState | "collected" | "cancelled";

export function isOpenState(value: unknown): value is OpenState {
  return openStates.some((state) => state === value);
}

export function isJobState(value: unknown): value is JobState {
  return isOpenState(value) || value === "collected" || value === "cancelled";
}

/**
 * What a button does to the status. "Take next" has its own request. "ready_undone" makes a job in
 * repair of a ready job, so its name in the history is different.
 */
export const statusChanges = [
  "waiting_for_parts",
  "in_repair",
  "ready",
  "ready_undone",
  "collected",
] as const;

export type StatusChange = (typeof statusChanges)[number];

export function isStatusChange(value: unknown): value is StatusChange {
  return statusChanges.some((change) => change === value);
}

const otherChanges = [
  "added",
  "plate_corrected",
  // The history never contains a customer name, because the app deletes old names.
  "name_corrected",
  // The problem.
  "corrected",
  "named_mechanic_changed",
  "repair_mechanic_changed",
  // A cancelled job gets the status before the cancellation again.
  "returned",
] as const;

/** What the history of a job can show: a new state, or a different change. */
export type HistoryChange = JobState | StatusChange | (typeof otherChanges)[number];

export function isHistoryChange(value: unknown): value is HistoryChange {
  return (
    isJobState(value) || isStatusChange(value) || otherChanges.some((change) => change === value)
  );
}

/** A job, as the server gives it to the pages of the staff. */
export interface StaffJob {
  /** A higher number has a later place in the queue order. */
  readonly id: number;
  /** Capital letters and digits only, for example `B1234XYZ`. */
  readonly plate: string;
  /** `null` after the deletion of the name. */
  readonly customerName: string | null;
  readonly problem: string;
  readonly status: JobState;
  readonly namedMechanic: StaffName | null;
  /** `null` as long as the job waits. */
  readonly repairMechanic: StaffName | null;
  /** Each change adds one. The server refuses a change of a job that is no longer the same. */
  readonly version: number;
}

/** An open job, as the server gives it to the queue screen. */
export interface QueueJob extends StaffJob {
  readonly status: OpenState;
}

/** Only a correction of the plate has plates. */
export type PlatesOfChange =
  | { readonly change: Exclude<HistoryChange, "plate_corrected"> }
  | {
      readonly change: "plate_corrected";
      readonly oldPlate: string;
      readonly newPlate: string;
    };

/** One row of the job history. */
export type JobEvent = PlatesOfChange & {
  /** In UTC, for example `2026-12-16T05:10:00.000Z`. */
  readonly time: string;
  readonly staffName: string;
  /** The new mechanic after a change of the mechanic. `null` is "no named mechanic". */
  readonly mechanicName: string | null;
};

export interface JobWithHistory extends StaffJob {
  /** The oldest event is first. */
  readonly history: readonly JobEvent[];
}

/** The data of a new job, as the pages send it to the server. */
export interface NewJob {
  readonly plate: string;
  readonly customerName: string;
  readonly problem: string;
  readonly namedMechanicId: number | null;
  /** The phone makes this number. The server does the same request one time only. */
  readonly requestNumber: string;
  /** Earlier tries of the same form with a different text. The phone does not know if they are saved. */
  readonly earlierRequestNumbers: readonly string[];
  /** The front desk knows that the plate already has an open job. */
  readonly acceptsSecondJob: boolean;
}

/** The data of the button "take next". The server selects the job. */
export interface TakeNextRequest {
  /** The phone makes this number. The server does the same request one time only. */
  readonly requestNumber: string;
  /** The mechanic knows that they still have a job in repair. */
  readonly acceptsOneMore: boolean;
}

/** The data of a button that changes the status. */
export interface StatusChangeRequest {
  /** The phone makes this number. The server does the same request one time only. */
  readonly requestNumber: string;
  readonly change: StatusChange;
  /** The version of the job that the person sees. */
  readonly version: number;
  /** The mechanic knows that they have a different job in repair. */
  readonly acceptsOneMore: boolean;
}

/** The data of the button that gives a job to a different mechanic. */
export interface MechanicChangeRequest {
  /** The phone makes this number. The server does the same request one time only. */
  readonly requestNumber: string;
  /** `null` removes the named mechanic. Only a waiting job can be without a mechanic. */
  readonly mechanicId: number | null;
  /** The version of the job that the person sees. */
  readonly version: number;
}

/** The data of the form "Perbaiki data". It has all values, also those that stay the same. */
export interface CorrectionRequest {
  /** The phone makes this number. The server does the same request one time only. */
  readonly requestNumber: string;
  /** The version of the job when the form opened. */
  readonly version: number;
  readonly plate: string;
  readonly customerName: string;
  readonly problem: string;
  readonly status: OpenState;
  readonly namedMechanicId: number | null;
  /** `null` for a waiting job, and only for this. */
  readonly repairMechanicId: number | null;
}

/** The data of the button that cancels a job. */
export interface CancellationRequest {
  /** The phone makes this number. The server does the same request one time only. */
  readonly requestNumber: string;
  /** The version of the job that the person sees. */
  readonly version: number;
}

/** The data of the button that opens a closed job again. */
export interface ReturnRequest extends CancellationRequest {
  /** The front desk knows that the plate has a different open job. */
  readonly acceptsSecondJob: boolean;
  /**
   * The mechanic who gets the job, because its mechanic was removed after the cancellation. `null` is
   * "no named mechanic". Without this value, the job keeps its mechanic.
   */
  readonly mechanicId?: number | null;
}

/** The largest number of characters that the app saves. */
export const maxLength = { customerName: 100, problem: 500 } as const;
