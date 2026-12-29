import {
  isOpenState,
  isStatusChange,
  type JobState,
  type OpenState,
  type StatusChange,
} from "../../shared/job.ts";
import {
  jobsToTake,
  neededMechanic,
  needsMechanic,
  type MechanicField,
} from "../../shared/queue-rules.ts";
import { isRemovalComplete, type StaffRecord } from "../../shared/staff-record.ts";
import type { StaffName } from "../../shared/staff.ts";
import { dayOf } from "../../shared/shop-day.ts";
import { canReturn, statusAfter } from "../../shared/status-rules.ts";
import type { Job, JobEvent, JobInput } from "../screens/job.ts";
import type { Correction } from "../screens/job-form.tsx";
import type { DayReport } from "../screens/report.tsx";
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
    const newEvent = mechanicEvent(needed, mechanic, staffName);
    return { ...job, [needed]: mechanic, history: [...job.history, newEvent] };
  });
}

/** The closed jobs that the front desk can open again. The newest one is first. */
export function returnableJobsOf({ jobs }: SampleShop): readonly Job[] {
  return jobs
    .filter((job) => canReturn(job, sampleNow))
    .sort(
      (a, b) => (b.closingTime?.getTime() ?? 0) - (a.closingTime?.getTime() ?? 0) || b.id - a.id,
    );
}

/** The status that a closed job gets when it comes back. */
export function statusAfterReturn({ status, history }: Job): OpenState {
  if (status === "collected") return "ready";
  // The last open status in the history. A return brings the same status back.
  return history
    .map(({ change }) => (isStatusChange(change) ? statusAfter(change) : change))
    .reduce<OpenState>((last, next) => (isOpenState(next) ? next : last), "waiting");
}

/** Without `mechanic`, the job keeps its mechanic. `null` is "Siapa saja". */
export function returnJob(
  shop: SampleShop,
  jobId: number,
  mechanic: StaffName | null | undefined,
  staffName: string,
): SampleShop {
  return changeJob(shop, jobId, (job) => {
    const status = statusAfterReturn(job);
    const needed = neededMechanic(status);
    const hasNewMechanic = mechanic !== undefined && needed !== undefined;
    return {
      ...job,
      ...(hasNewMechanic ? { [needed]: mechanic } : {}),
      status,
      closingTime: null,
      history: [
        ...job.history,
        event(job.status === "collected" ? "ready" : "returned", staffName),
        ...(hasNewMechanic ? [mechanicEvent(needed, mechanic, staffName)] : []),
      ],
    };
  });
}

export function correctJob(
  shop: SampleShop,
  jobId: number,
  { status, ...data }: Correction,
  staffName: string,
): SampleShop {
  return changeJob(shop, jobId, (job) => {
    const { namedMechanic, repairMechanic } = data;
    const events: JobEvent[] = [];
    if (data.plate !== job.plate) {
      events.push({
        change: "plate_corrected",
        oldPlate: job.plate,
        newPlate: data.plate,
        staffName,
        time: sampleNow,
        mechanicName: null,
      });
    }
    if (data.customerName !== job.customerName) events.push(event("name_corrected", staffName));
    if (data.problem !== job.problem) events.push(event("corrected", staffName));
    if (namedMechanic?.id !== job.namedMechanic?.id) {
      events.push(mechanicEvent("namedMechanic", namedMechanic, staffName));
    }
    if (repairMechanic !== null && repairMechanic.id !== job.repairMechanic?.id) {
      events.push(mechanicEvent("repairMechanic", repairMechanic, staffName));
    }
    const corrected = { ...job, ...data, history: [...job.history, ...events] };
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

function event(
  change: Exclude<JobEvent["change"], "plate_corrected">,
  staffName: string,
): JobEvent {
  return { change, staffName, time: sampleNow, mechanicName: null };
}

function mechanicEvent(
  field: MechanicField,
  mechanic: StaffName | null,
  staffName: string,
): JobEvent {
  const change = field === "namedMechanic" ? "named_mechanic_changed" : "repair_mechanic_changed";
  return { ...event(change, staffName), mechanicName: mechanic?.name ?? null };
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
