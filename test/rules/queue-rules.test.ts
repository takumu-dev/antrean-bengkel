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
    for (const jobs of [example, example.toReversed()]) {
      expect(example.map((job) => numberInFront(job, jobs))).toEqual([0, 1, 2, 2, 3, 5]);
    }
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

  test('"take next" leaves only older jobs that have the name of a different mechanic', () => {
    const started = { named: 0, unnamed: 0 };
    forEachQueue((jobs) => {
      for (const mechanicId of mechanicIds) {
        const next = jobsToTake(mechanicId, jobs)[0];
        if (next === undefined) continue;
        const older = jobs.filter(({ id, status }) => status === "waiting" && id < next.id);
        for (const { namedMechanic } of older) {
          expect([null, mechanicId]).not.toContain(namedMechanic?.id ?? null);
        }
        const isNamed = next.namedMechanic !== null;
        started[isNamed ? "named" : "unnamed"] += 1;
        expect(numberInFront(next, jobs)).toBe(isNamed ? 0 : older.length);
      }
    });
    for (const count of Object.values(started)) expect(count).toBeGreaterThan(200);
  });

  test("the number is never too low: not more jobs than this start before the job", () => {
    const exact = { named: 0, unnamed: 0 };
    for (const seed of seeds) {
      const random = randomFrom(seed);
      let jobs = randomQueue(random, mechanicIds);
      const jobsAtStart = jobs;
      const takenBy = new Map<number, number>(mechanicIds.map((id) => [id, 0]));
      let taken = 0;

      while (jobs.some(({ status }) => status === "waiting")) {
        // New jobs come while the mechanics work.
        if (jobs.length < 20 && random(3) === 0) {
          jobs = [...jobs, waiting(jobs.length + 1, pick(random, [null, ...mechanicIds]))];
        }
        const mechanicId = pick(random, mechanicIds);
        const next = jobsToTake(mechanicId, jobs)[0];
        if (next === undefined) continue;

        const own = takenBy.get(mechanicId) ?? 0;
        // A customer who asked for a mechanic waits only for the work of this mechanic.
        const isNamed = next.namedMechanic !== null;
        const startedBefore = isNamed ? own : taken;
        if (jobsAtStart.includes(next)) {
          const number = numberInFront(next, jobsAtStart) ?? 0;
          expect(startedBefore).toBeLessThanOrEqual(number);
          if (startedBefore === number && number > 0) exact[isNamed ? "named" : "unnamed"] += 1;
        }
        takenBy.set(mechanicId, own + 1);
        taken += 1;
        jobs = jobs.map((job) => (job === next ? { ...job, status: "in_repair" } : job));
      }
    }
    // A number that is always too high also passes the check above. This one is often exact.
    for (const count of Object.values(exact)) expect(count).toBeGreaterThan(100);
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

  test("the return of a waiting job adds one to some later numbers, and changes no earlier one", () => {
    let larger = 0;
    forEachQueue((jobs, random) => {
      const waitingJobs = jobs.filter(({ status }) => status === "waiting");
      const returned = waitingJobs[random(waitingJobs.length + 1)];
      if (returned === undefined) return;
      const without = jobs.map((job) =>
        job === returned ? { ...job, status: "cancelled" as const } : job,
      );
      const after = without.map((job) => (job.id === returned.id ? returned : job));
      for (const [index, job] of after.entries()) {
        const other = without[index];
        if (other === undefined || job.id === returned.id) continue;
        const increase = (numberInFront(job, after) ?? 0) - (numberInFront(other, without) ?? 0);
        expect([0, job.id > returned.id ? 1 : 0]).toContain(increase);
        larger += increase;
      }
    });
    expect(larger).toBeGreaterThan(200);
  });

  test("on a day with many changes, a number goes up only after a return", () => {
    const counts = { added: 0, taken: 0, cancelled: 0, returned: 0 };
    for (const seed of seeds) {
      const random = randomFrom(seed);
      let jobs: readonly Place[] = [];
      for (let step = 0; step < 30; step += 1) {
        const change = pick(random, ["added", "taken", "cancelled", "returned"] as const);
        const mechanicId = pick(random, mechanicIds);
        // Only a waiting job was cancelled, so a return makes it wait again.
        const candidates = {
          added: [waiting(jobs.length + 1, pick(random, [null, ...mechanicIds]))],
          taken: jobsToTake(mechanicId, jobs).slice(0, 1),
          cancelled: jobs.filter(({ status }) => status === "waiting"),
          returned: jobs.filter(({ status }) => status === "cancelled"),
        }[change];
        const changed = candidates[random(candidates.length)];
        if (changed === undefined) continue;
        counts[change] += 1;
        const status = {
          added: "waiting",
          taken: "in_repair",
          cancelled: "cancelled",
          returned: "waiting",
        } as const;
        const newJob = { ...changed, status: status[change] };
        const newJobs =
          change === "added"
            ? [...jobs, newJob]
            : jobs.map((job) => (job.id === newJob.id ? newJob : job));
        for (const job of jobs) {
          if (job.id === newJob.id || job.status !== "waiting") continue;
          const before = numberInFront(job, jobs) ?? 0;
          const after = numberInFront(job, newJobs) ?? 0;
          if (change !== "returned") expect(after).toBeLessThanOrEqual(before);
        }
        jobs = newJobs;
      }
    }
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(500);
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
