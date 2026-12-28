export const jobStatuses = ["waiting", "in_repair"] as const;

export type JobStatus = (typeof jobStatuses)[number];

export interface Job {
  readonly id: number;
  /** Capital letters and digits only, for example `B1234XYZ`. */
  readonly plate: string;
  readonly status: JobStatus;
}

export function isJobStatus(value: unknown): value is JobStatus {
  return jobStatuses.some((status) => status === value);
}
