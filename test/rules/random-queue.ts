import type { JobState } from "../../src/shared/job.ts";
import type { Place } from "../../src/shared/queue-rules.ts";

/** Half of the jobs wait, because only these jobs have a place in the queue. */
const states: readonly JobState[] = [
  "waiting",
  "waiting",
  "waiting",
  "waiting",
  "waiting",
  "in_repair",
  "waiting_for_parts",
  "ready",
  "collected",
  "cancelled",
];

/** Gives a number from 0 to `limit` - 1. */
export type Random = (limit: number) => number;

/** The same seed gives the same numbers, so that a failure can come again. */
export function randomFrom(seed: number): Random {
  let state = seed;
  return (limit) => {
    // The numbers of "Mulberry32", a small generator.
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
  };
}

export function pick<Item>(random: Random, items: readonly [Item, ...(readonly Item[])]): Item {
  return items[random(items.length)] ?? items[0];
}

/** Up to 12 jobs in queue order, with named mechanics from this list. */
export function randomQueue(random: Random, mechanicIds: readonly number[]): readonly Place[] {
  return Array.from({ length: random(13) }, (_, index) => {
    const mechanicId = mechanicIds[random(mechanicIds.length * 2)];
    return {
      id: index + 1,
      status: states[random(states.length)] ?? "waiting",
      namedMechanic: mechanicId === undefined ? null : { id: mechanicId },
    };
  });
}
