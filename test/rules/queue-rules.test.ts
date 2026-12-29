import { describe, expect, test } from "vitest";
import {
  jobsToTake,
  needsMechanic,
  numberInFront,
  type Place,
} from "../../src/shared/queue-rules.ts";
import { pick, randomFrom, randomQueue, type Random } from "./random-queue.ts";

const budi = 1;
const andi = 2;
const mechanicIds = [budi, andi, 3] as const;

function waiting(id: number, mechanicId: number | null): Place {
  return { id, status: "waiting", namedMechanic: mechanicId === null ? null : { id: mechanicId } };
}

describe("the example of section 5.2 of the specification", () => {
  const example = [
    waiting(1, null),
    waiting(2, budi),
    waiting(3, null),
    waiting(4, andi),
    waiting(5, budi),
    waiting(6, null),
  ];

  test("each job has the number in front of the table", () => {
    expect(example.map((job) => numberInFront(job, example))).toEqual([0, 1, 1, 2, 3, 2]);
  });

  test.each([
    ["Budi", budi, [1, 2, 3, 5, 6]],
    ["Andi", andi, [1, 3, 4, 6]],
    ["a mechanic with no named job", 3, [1, 3, 6]],
  ])("%s can take the jobs with their name or no name, the oldest first", (_, mechanic, ids) => {
    const inOtherSequence = example.toReversed();
    expect(jobsToTake(mechanic, inOtherSequence).map(({ id }) => id)).toEqual(ids);
  });
});

describe("in 500 random queues", () => {
  const seeds = Array.from({ length: 500 }, (_, seed) => seed);

  function forEachQueue(check: (jobs: readonly Place[], random: Random) => void): void {
    for (const seed of seeds) {
      const random = randomFrom(seed);
      check(randomQueue(random, mechanicIds), random);
    }
  }

  test('"take next" never starts a job with a number in front that is more than 0', () => {
    let started = 0;
    forEachQueue((jobs) => {
      for (const mechanicId of mechanicIds) {
        const next = jobsToTake(mechanicId, jobs)[0];
        if (next === undefined) continue;
        started += 1;
        expect(numberInFront(next, jobs)).toBe(0);
      }
    });
    expect(started).toBeGreaterThan(500);
  });

  test("a new job never changes the number of an earlier job", () => {
    forEachQueue((jobs, random) => {
      const mechanicId = pick(random, [null, ...mechanicIds]);
      const longerQueue = [...jobs, waiting(jobs.length + 1, mechanicId)];
      for (const job of jobs) {
        expect(numberInFront(job, longerQueue)).toBe(numberInFront(job, jobs));
      }
    });
  });

  test("the number of a job does not go up when a mechanic takes a job or a job is cancelled", () => {
    let smaller = 0;
    forEachQueue((jobs, random) => {
      const next = jobsToTake(pick(random, mechanicIds), jobs)[0];
      const cancelled = jobs[random(jobs.length + 1)];
      for (const [changed, status] of [
        [next, "in_repair"],
        [cancelled, "cancelled"],
      ] as const) {
        const newJobs = jobs.map((job) => (job === changed ? { ...job, status } : job));
        for (const [index, job] of jobs.entries()) {
          const newJob = newJobs[index];
          if (newJob === undefined || job === changed) continue;
          const before = numberInFront(job, jobs) ?? 0;
          const after = numberInFront(newJob, newJobs) ?? 0;
          expect(after).toBeLessThanOrEqual(before);
          if (after < before) smaller += 1;
        }
      }
    });
    expect(smaller).toBeGreaterThan(500);
  });

  test("a new name for one job changes no earlier job, and each later job by one or not at all", () => {
    let changes = 0;
    forEachQueue((jobs, random) => {
      const renamed = jobs[random(jobs.length + 1)];
      const id = pick(random, [...mechanicIds, null]);
      const namedMechanic = id === null ? null : { id };
      const newJobs = jobs.map((job) => (job === renamed ? { ...job, namedMechanic } : job));
      for (const job of jobs) {
        if (renamed === undefined || job === renamed) continue;
        const before = numberInFront(job, jobs) ?? 0;
        const after = numberInFront(job, newJobs) ?? 0;
        expect(Math.abs(after - before)).toBeLessThanOrEqual(job.id > renamed.id ? 1 : 0);
        if (after !== before) changes += 1;
      }
    });
    expect(changes).toBeGreaterThan(50);
  });

  test("only waiting jobs have a number in front", () => {
    forEachQueue((jobs) => {
      for (const job of jobs) {
        expect(numberInFront(job, jobs) !== null).toBe(job.status === "waiting");
      }
    });
  });
});

test("a job needs its named mechanic while it waits, and its repair mechanic during the repair", () => {
  const job = { id: 1, namedMechanic: { id: budi }, repairMechanic: { id: andi } };
  const states = [
    ["waiting", true, false],
    ["in_repair", false, true],
    ["waiting_for_parts", false, true],
    ["ready", false, false],
    ["collected", false, false],
    ["cancelled", false, false],
  ] as const;

  for (const [status, needsBudi, needsAndi] of states) {
    expect(needsMechanic({ ...job, status }, budi), status).toBe(needsBudi);
    expect(needsMechanic({ ...job, status }, andi), status).toBe(needsAndi);
  }
  const free = { id: 1, namedMechanic: null, repairMechanic: null };
  expect(needsMechanic({ ...free, status: "waiting" }, budi)).toBe(false);
});
