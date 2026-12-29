import type { JobState } from "../../shared/job.ts";
import type { StaffRecord } from "../../shared/staff-record.ts";
import type { StaffName, StaffRole } from "../../shared/staff.ts";
import type { Job, JobEvent } from "../screens/job.ts";
import type { DayReport } from "../screens/report.tsx";
import { text } from "../text.ts";

/** The sample shop always has the same day, so that its numbers and times agree. */
export const sampleNow = new Date("2026-12-16T14:30:00+07:00");

const wulan = { id: 1, name: "Wulan" };
const dewi = { id: 2, name: "Dewi" };
const agus = { id: 3, name: "Agus" };
const joko = { id: 4, name: "Joko" };
const rian = { id: 5, name: "Rian" };

/** The person of each role in the sample screens. */
export const samplePerson = {
  front_desk: dewi,
  mechanic: agus,
  owner: wulan,
} as const satisfies Record<StaffRole, StaffName>;

/** The waiting job that the sample customer sees. */
export const sampleCustomerJobId = 891;

/** The shop finds the jobs of a person without access itself. */
export type SampleStaffMember = Omit<StaffRecord, "jobsToMove">;

const hasAccess = { accessStopped: false, isRemoved: false } as const;

export const sampleStaff: readonly SampleStaffMember[] = [
  { ...wulan, roles: ["owner"], ...hasAccess },
  { ...dewi, roles: ["front_desk"], ...hasAccess },
  { ...agus, roles: ["mechanic"], ...hasAccess },
  { ...joko, roles: ["mechanic"], ...hasAccess },
  { ...rian, roles: ["mechanic", "front_desk"], ...hasAccess },
];

/** The days before the sample day. The report of the sample day comes from the jobs. */
export const sampleReports: ReadonlyMap<string, DayReport> = new Map([
  ["2026-12-15", dayReport(23, 9, 7, 8)],
  ["2026-12-14", dayReport(26, 8, 9, 8)],
  ["2026-12-12", dayReport(27, 10, 8, 9)],
  ["2026-12-11", dayReport(22, 7, 8, 8)],
]);

function dayReport(collected: number, agus: number, joko: number, rian: number): DayReport {
  return {
    collected,
    repairsByMechanic: [
      { name: "Agus", count: agus },
      { name: "Joko", count: joko },
      { name: "Rian", count: rian },
    ],
  };
}

const { problems } = text.sample;

/**
 * Two old visits of the first plate, one old cancelled job, two jobs that are collected today, and
 * the open jobs. The six waiting jobs have the named mechanics of the example in section 5.2 of the
 * specification.
 */
export const sampleJobs: readonly Job[] = [
  sampleJob(97, "B3817KTR", null, problems.brakePads, null, joko, [
    ["added", "2025-11-20T09:15"],
    ["in_repair", "2025-11-20T09:40"],
    ["ready", "2025-11-20T10:30"],
    ["collected", "2025-11-20T11:05"],
  ]),
  sampleJob(702, "B3817KTR", "Pak Darma", problems.service, agus, agus, [
    ["added", "2026-10-05T08:20"],
    ["in_repair", "2026-10-05T08:25"],
    ["waiting_for_parts", "2026-10-05T09:10"],
    ["in_repair", "2026-10-06T10:00"],
    ["ready", "2026-10-06T11:15"],
    ["collected", "2026-10-06T16:40"],
  ]),
  sampleJob(866, "L6124OPA", "Mas Bayu", problems.engine, null, null, [
    ["added", "2026-12-15T15:50"],
    ["cancelled", "2026-12-15T16:05"],
  ]),
  sampleJob(881, "F2943HIS", "Bu Ningsih", problems.oil, null, joko, [
    ["added", "2026-12-16T08:05"],
    ["in_repair", "2026-12-16T08:10"],
    ["ready", "2026-12-16T08:45"],
    ["collected", "2026-12-16T09:30"],
  ]),
  sampleJob(882, "B5018GPE", "Pak Surya", problems.tire, null, rian, [
    ["added", "2026-12-16T08:12"],
    ["in_repair", "2026-12-16T08:15"],
    ["ready", "2026-12-16T08:50"],
    ["collected", "2026-12-16T10:20"],
  ]),
  sampleJob(883, "B3817KTR", "Pak Darma", problems.oil, null, agus, [
    ["added", "2026-12-16T09:05"],
    ["in_repair", "2026-12-16T09:20"],
    ["ready", "2026-12-16T10:05"],
  ]),
  sampleJob(884, "L5206QN", "Mbak Lestari", problems.tire, rian, rian, [
    ["added", "2026-12-16T09:30"],
    ["in_repair", "2026-12-16T09:35"],
    ["ready", "2026-12-16T11:10"],
  ]),
  sampleJob(885, "AB4471ZU", "Pak Gunawan", problems.brake, null, joko, [
    ["added", "2026-12-16T10:15"],
    ["in_repair", "2026-12-16T13:20"],
  ]),
  sampleJob(886, "B6093WFD", "Bu Ratih", problems.service, null, rian, [
    ["added", "2026-12-16T10:40"],
    ["in_repair", "2026-12-16T13:45"],
  ]),
  sampleJob(887, "N2718EKA", "Mas Fajar", problems.clutch, agus, agus, [
    ["added", "2026-12-16T11:00"],
    ["in_repair", "2026-12-16T11:15"],
    ["waiting_for_parts", "2026-12-16T11:50"],
  ]),
  sampleJob(888, "AG5540YV", "Bu Endah", problems.lamp, null, null, [
    ["added", "2026-12-16T11:25"],
  ]),
  sampleJob(889, "B4982TUX", "Pak Yanto", problems.service, joko, null, [
    ["added", "2026-12-16T12:10"],
  ]),
  sampleJob(890, "AE3365JM", "Mbak Putri", problems.chain, null, null, [
    ["added", "2026-12-16T12:55"],
  ]),
  sampleJob(891, "L6124OPA", "Mas Bayu", problems.engine, rian, null, [
    ["added", "2026-12-16T13:15"],
  ]),
  sampleJob(892, "B5739UZH", "Pak Slamet", problems.battery, joko, null, [
    ["added", "2026-12-16T13:40"],
  ]),
  sampleJob(893, "K2096RB", "Bu Aminah", problems.oil, null, null, [["added", "2026-12-16T14:05"]]),
];

/** The front desk does the first and the last change. The repair mechanic does the others. */
function sampleJob(
  id: number,
  plate: string,
  customerName: string | null,
  problem: string,
  namedMechanic: StaffName | null,
  repairMechanic: StaffName | null,
  changes: readonly (readonly [change: JobState | "added", time: string])[],
): Job {
  const history = changes.map(([change, time]): JobEvent => {
    const isFrontDesk = change === "added" || change === "collected" || change === "cancelled";
    return {
      change,
      time: new Date(`${time}:00+07:00`),
      staffName: isFrontDesk ? dewi.name : (repairMechanic?.name ?? ""),
      mechanicName: null,
    };
  });
  const lastChange = changes.at(-1)?.[0] ?? "added";
  function timeOf(...states: readonly JobEvent["change"][]): Date | null {
    return history.filter(({ change }) => states.includes(change)).at(-1)?.time ?? null;
  }
  return {
    id,
    plate,
    customerName,
    problem,
    namedMechanic,
    repairMechanic,
    status: lastChange === "added" ? "waiting" : lastChange,
    readyTime: timeOf("ready"),
    closingTime: timeOf("collected", "cancelled"),
    history,
  };
}
