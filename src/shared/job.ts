import type { StaffName } from "./staff.ts";

/** In the order of the queue screen and the TV. */
export const openStates = ["ready", "in_repair", "waiting_for_parts", "waiting"] as const;

export type OpenState = (typeof openStates)[number];

/** The five statuses of the glossary, and the end of a job that the shop does not complete. */
export type JobState = OpenState | "collected" | "cancelled";

export function isOpenState(value: unknown): value is OpenState {
  return openStates.some((state) => state === value);
}

/** An open job, as the server gives it to the queue screen. */
export interface QueueJob {
  /** A higher number has a later place in the queue order. */
  readonly id: number;
  /** Capital letters and digits only, for example `B1234XYZ`. */
  readonly plate: string;
  /** `null` after the deletion of the name. */
  readonly customerName: string | null;
  readonly problem: string;
  readonly status: OpenState;
  readonly namedMechanic: StaffName | null;
  /** `null` as long as the job waits. */
  readonly repairMechanic: StaffName | null;
}

/** The data of a new job, as the pages send it to the server. */
export interface NewJob {
  readonly plate: string;
  readonly customerName: string;
  readonly problem: string;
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

/** The largest number of characters that the app saves. */
export const maxLength = { customerName: 100, problem: 500 } as const;
