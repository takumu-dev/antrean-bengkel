import { reset } from "cloudflare:test";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { StatusChange } from "../../src/shared/job.ts";
import type { StaffRole } from "../../src/shared/staff.ts";
import { fetchAs, prepareShop, type StaffId } from "./requests.ts";

// The table of section 4 of the specification, for all actions that exist now. The people of the
// sample data have one role each, and Rian has two. The test "the server refuses each change that the
// table of section 5.1 does not permit" checks the changes of a status for each person in detail.

const people = {
  owner: 1,
  front_desk: 2,
  mechanic: 3,
} as const satisfies Record<StaffRole, StaffId>;
const frontDesk = people.front_desk;
const mechanic = people.mechanic;
const mechanicAtFrontDesk = 5;

function post(staffId: StaffId, address: string, data: object = {}): Promise<Response> {
  const body = JSON.stringify({ requestNumber: crypto.randomUUID(), ...data });
  return fetchAs(staffId, address, { method: "POST", body });
}

function change(staffId: StaffId, newChange: StatusChange, version: number): Promise<Response> {
  return post(staffId, "/api/jobs/1/changes", { change: newChange, version });
}

/** Agus is the repair mechanic of job 1. */
async function prepareJob(...changes: readonly StatusChange[]): Promise<number> {
  expect((await post(mechanic, "/api/jobs/take-next")).status).toBe(200);
  let version = 2;
  for (const newChange of changes) {
    expect((await change(mechanic, newChange, version)).status).toBe(200);
    version += 1;
  }
  return version;
}

const newJob = { plate: "D1234ABC", customerName: "Bu Tuti", problem: "Ganti oli" };

const correction = {
  ...newJob,
  version: 1,
  status: "waiting",
  namedMechanicId: null,
  repairMechanicId: null,
};

const newPerson = { name: "Sari", roles: ["owner"], pin: "482915" };

interface Action {
  readonly name: string;
  readonly permitted: readonly StaffRole[];
  readonly mechanicAtFrontDesk: boolean;
  readonly run: (staffId: StaffId) => Promise<Response>;
}

const everyone: readonly StaffRole[] = ["owner", "front_desk", "mechanic"];
const deskRoles: readonly StaffRole[] = ["owner", "front_desk"];

const actions: readonly Action[] = [
  {
    name: "see the queue",
    permitted: everyone,
    mechanicAtFrontDesk: true,
    run: (staffId) => fetchAs(staffId, "/api/jobs"),
  },
  {
    name: "see a job",
    permitted: everyone,
    mechanicAtFrontDesk: true,
    run: (staffId) => fetchAs(staffId, "/api/jobs/1"),
  },
  {
    name: "add a job",
    permitted: deskRoles,
    mechanicAtFrontDesk: true,
    run: (staffId) => post(staffId, "/api/jobs", newJob),
  },
  {
    name: "take the next job",
    permitted: ["mechanic"],
    mechanicAtFrontDesk: true,
    run: (staffId) => post(staffId, "/api/jobs/take-next"),
  },
  {
    // The mechanic in this table is the repair mechanic of the job.
    name: "make a job ready",
    permitted: everyone,
    mechanicAtFrontDesk: true,
    run: async (staffId) => change(staffId, "ready", await prepareJob()),
  },
  {
    name: "undo ready",
    permitted: ["mechanic"],
    mechanicAtFrontDesk: false,
    run: async (staffId) => change(staffId, "ready_undone", await prepareJob("ready")),
  },
  {
    name: "mark a job as collected",
    permitted: deskRoles,
    mechanicAtFrontDesk: true,
    run: async (staffId) => change(staffId, "collected", await prepareJob("ready")),
  },
  {
    name: "give a job to a named mechanic",
    permitted: deskRoles,
    mechanicAtFrontDesk: true,
    run: (staffId) => post(staffId, "/api/jobs/1/mechanic", { version: 1, mechanicId: mechanic }),
  },
  {
    name: "correct a job",
    permitted: deskRoles,
    mechanicAtFrontDesk: true,
    run: (staffId) => post(staffId, "/api/jobs/1/correction", correction),
  },
  {
    name: "cancel a job",
    permitted: deskRoles,
    mechanicAtFrontDesk: true,
    run: (staffId) => post(staffId, "/api/jobs/1/cancellation", { version: 1 }),
  },
  {
    name: "return a cancelled job",
    permitted: deskRoles,
    mechanicAtFrontDesk: true,
    run: async (staffId) => {
      const cancelled = await post(frontDesk, "/api/jobs/1/cancellation", { version: 1 });
      expect(cancelled.status).toBe(200);
      return post(staffId, "/api/jobs/1/return", { version: 2 });
    },
  },
  {
    name: "see the staff",
    permitted: ["owner"],
    mechanicAtFrontDesk: false,
    run: (staffId) => fetchAs(staffId, "/api/staff"),
  },
  {
    name: "add a person",
    permitted: ["owner"],
    mechanicAtFrontDesk: false,
    run: (staffId) => post(staffId, "/api/staff", newPerson),
  },
  {
    name: "set a new PIN",
    permitted: ["owner"],
    mechanicAtFrontDesk: false,
    run: (staffId) => post(staffId, "/api/staff/4/pin", { pin: newPerson.pin }),
  },
  {
    name: "stop a sign-in",
    permitted: ["owner"],
    mechanicAtFrontDesk: false,
    run: (staffId) => post(staffId, "/api/staff/4/stop"),
  },
  {
    name: "remove a person",
    permitted: ["owner"],
    mechanicAtFrontDesk: false,
    run: (staffId) => post(staffId, "/api/staff/4/remove"),
  },
];

beforeEach(prepareShop);

afterEach(async () => {
  await reset();
});

const cases = actions.flatMap((action) => [
  ...everyone.map((role) => ({
    who: role.replace("_", " "),
    staffId: people[role],
    isPermitted: action.permitted.includes(role),
    action,
  })),
  {
    who: "mechanic at the front desk",
    staffId: mechanicAtFrontDesk,
    isPermitted: action.mechanicAtFrontDesk,
    action,
  } as const,
]);

test.each(cases.filter(({ isPermitted }) => isPermitted))(
  "the $who can $action.name",
  async ({ staffId, action }) => {
    expect((await action.run(staffId)).ok).toBe(true);
  },
);

test.each(cases.filter(({ isPermitted }) => !isPermitted))(
  "the $who cannot $action.name",
  async ({ staffId, action }) => {
    const response = await action.run(staffId);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "not_permitted" });
  },
);

test("a mechanic cannot change the job of a different mechanic", async () => {
  const version = await prepareJob();

  expect((await change(4, "ready", version)).status).toBe(403);
  expect((await change(frontDesk, "ready", version)).status).toBe(200);
});
