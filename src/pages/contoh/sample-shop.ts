import { isOpenState, type JobState, type StatusChange } from "../../shared/job.ts";
import { jobsToTake, neededMechanic, needsMechanic } from "../../shared/queue-rules.ts";
import { isRemovalComplete, type StaffRecord } from "../../shared/staff-record.ts";
import type { StaffName } from "../../shared/staff.ts";
import { statusAfter } from "../../shared/status-rules.ts";
import type { Job, JobEvent, JobInput } from "../screens/job.ts";
import type { Correction } from "../screens/job-form.tsx";
import type { DayReport } from "../screens/report.tsx";
import { dayOf } from "../screens/shop-time.ts";
import {
  sampleJobs,
  sampleNow,
  sampleReports,
  sampleStaff,
  type SampleStaffMember,
} from "./sample-data.ts";

/**
 * The data of the sample screens. It exists only in the memory of the page, so a reload brings the
 * first data back. The server gets nothing.
 */
export interface SampleShop {
  readonly jobs: readonly Job[];
  /** Also the removed people. */
  readonly staff: readonly SampleStaffMember[];
  readonly tvCode: string;
}

export const firstSampleShop: SampleShop = {
  jobs: sampleJobs,
  staff: sampleStaff,
  tvCode: "K7MPWX4RHT9C",
};

export function addJob(shop: SampleShop, input: JobInput, staffName: string): SampleShop {
  const job: Job = {
    ...input,
    id: nextJobId(shop),
    status: "waiting",
    repairMechanic: null,
    readyTime: null,
    closingTime: null,
    history: [event("added", staffName)],
  };
  return { ...shop, jobs: [...shop.jobs, job] };
}

export function nextJobId(shop: SampleShop): number {
  return Math.max(...shop.jobs.map((job) => job.id)) + 1;
}

export function nextJobOf(shop: SampleShop, mechanic: StaffName): Job | undefined {
  return jobsToTake(mechanic.id, shop.jobs)[0];
}

export function takeNext(shop: SampleShop, mechanic: StaffName): SampleShop {
  const next = nextJobOf(shop, mechanic);
  if (next === undefined) return shop;
  return changeJob(shop, next.id, (job) => ({
    ...setStatus(job, "in_repair", mechanic.name),
    repairMechanic: mechanic,
  }));
}

export function changeStatus(
  shop: SampleShop,
  jobId: number,
  status: JobState,
  staffName: string,
): SampleShop {
  return changeJob(shop, jobId, (job) => setStatus(job, status, staffName));
}

/** One of the normal changes. An undo has its own name in the history. */
export function makeChange(
  shop: SampleShop,
  jobId: number,
  change: StatusChange,
  staffName: string,
): SampleShop {
  return changeJob(shop, jobId, (job) => ({
    ...setStatus(job, statusAfter(change), staffName),
    history: [...job.history, event(change, staffName)],
  }));
}

/** `mechanic` is `null` for "Siapa saja". */
export function changeMechanic(
  shop: SampleShop,
  jobId: number,
  mechanic: StaffName | null,
  staffName: string,
): SampleShop {
  return changeJob(shop, jobId, (job) => {
    const needed = neededMechanic(job.status);
    if (needed === undefined) return job;
    const change =
      needed === "namedMechanic" ? "named_mechanic_changed" : "repair_mechanic_changed";
    const newEvent = { ...event(change, staffName), mechanicName: mechanic?.name ?? null };
    return { ...job, [needed]: mechanic, history: [...job.history, newEvent] };
  });
}

export function correctJob(
  shop: SampleShop,
  jobId: number,
  { status, ...data }: Correction,
  staffName: string,
): SampleShop {
  return changeJob(shop, jobId, (job) => {
    const corrected = {
      ...job,
      ...data,
      history: [...job.history, event("corrected", staffName)],
    };
    return status === job.status ? corrected : setStatus(corrected, status, staffName);
  });
}

function changeJob(shop: SampleShop, jobId: number, change: (job: Job) => Job): SampleShop {
  return { ...shop, jobs: shop.jobs.map((job) => (job.id === jobId ? change(job) : job)) };
}

function setStatus(job: Job, status: JobState, staffName: string): Job {
  return {
    ...job,
    status,
    readyTime: readyTimeAfter(job, status),
    closingTime: isOpenState(status) ? null : sampleNow,
    history: [...job.history, event(status, staffName)],
  };
}

function readyTimeAfter(job: Job, status: JobState): Date | null {
  if (status === "ready") return job.readyTime ?? sampleNow;
  return status === "collected" || status === "cancelled" ? job.readyTime : null;
}

function event(change: JobEvent["change"], staffName: string): JobEvent {
  return { change, staffName, time: sampleNow, mechanicName: null };
}

/** Section 5.6 of the specification. */
export function reportOf(shop: SampleShop, day: string): DayReport {
  if (day !== dayOf(sampleNow)) {
    return sampleReports.get(day) ?? { collected: 0, repairsByMechanic: [] };
  }
  const repairs = shop.jobs.filter(
    (job) => job.status !== "cancelled" && job.readyTime !== null && dayOf(job.readyTime) === day,
  );
  const names = [...new Set(repairs.map((job) => job.repairMechanic?.name ?? ""))].sort();
  return {
    collected: shop.jobs.filter(
      (job) =>
        job.status === "collected" && job.closingTime !== null && dayOf(job.closingTime) === day,
    ).length,
    repairsByMechanic: names.map((name) => ({
      name,
      count: repairs.filter((job) => job.repairMechanic?.name === name).length,
    })),
  };
}

/** The active staff, and each removed person whom a job still needs. */
export function staffRecordsOf({ staff, jobs }: SampleShop): readonly StaffRecord[] {
  return staff
    .map((member) => ({
      ...member,
      jobsToMove: member.accessStopped
        ? jobs
            .filter((job) => needsMechanic(job, member.id))
            .map((job) => ({ ...job, version: job.history.length }))
        : [],
    }))
    .filter((person) => !isRemovalComplete(person));
}

export function changeStaffMember(
  shop: SampleShop,
  id: number,
  change: Partial<SampleStaffMember>,
): SampleShop {
  return {
    ...shop,
    staff: shop.staff.map((member) => (member.id === id ? { ...member, ...change } : member)),
  };
}

export function newTvCode(shop: SampleShop): SampleShop {
  // No similar pairs such as 0 and O, because a person types the code with a remote control.
  const signs = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const numbers = crypto.getRandomValues(new Uint8Array(12));
  const tvCode = Array.from(numbers, (number) => signs.charAt(number % signs.length)).join("");
  return { ...shop, tvCode };
}
