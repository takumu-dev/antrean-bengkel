import { expect, test } from "vitest";
import { statusChanges, type JobState } from "../../src/shared/job.ts";
import { permittedChanges } from "../../src/shared/status-rules.ts";

const budi = { id: 1, isFrontDesk: false };
const andi = { id: 2, isFrontDesk: false };
const dewi = { id: 3, isFrontDesk: true };
const budiAtFrontDesk = { id: 1, isFrontDesk: true };

function repairedByBudi(status: JobState) {
  return { status, repairMechanic: { id: 1 } };
}

// Section 5.1 of the specification.
test.each([
  ["in_repair", budi, ["ready", "waiting_for_parts"]],
  ["in_repair", dewi, ["ready", "waiting_for_parts"]],
  ["waiting_for_parts", budi, ["in_repair"]],
  ["waiting_for_parts", dewi, ["in_repair"]],
  ["ready", budi, ["ready_undone"]],
  ["ready", dewi, ["collected"]],
  ["ready", budiAtFrontDesk, ["collected", "ready_undone"]],
] as const)("a job that is %s can get these changes from %j: %j", (status, person, changes) => {
  expect(permittedChanges(repairedByBudi(status), person)).toEqual(changes);
});

test.each(["in_repair", "waiting_for_parts", "ready"] as const)(
  "a different mechanic cannot change a job that is %s",
  (status) => {
    expect(permittedChanges(repairedByBudi(status), andi)).toEqual([]);
  },
);

test.each(["collected", "cancelled"] as const)("nobody can change a job that is %s", (status) => {
  for (const person of [budi, andi, dewi, budiAtFrontDesk]) {
    expect(permittedChanges(repairedByBudi(status), person)).toEqual([]);
  }
});

test('only "take next" starts a waiting job', () => {
  for (const person of [budi, dewi, budiAtFrontDesk]) {
    expect(permittedChanges({ status: "waiting", repairMechanic: null }, person)).toEqual([]);
  }
});

test("each change is permitted for a person in a status", () => {
  const states = ["in_repair", "waiting_for_parts", "ready"] as const;
  const permitted = states.flatMap((status) =>
    permittedChanges(repairedByBudi(status), budiAtFrontDesk),
  );
  expect([...permitted].sort()).toEqual([...statusChanges].sort());
});
