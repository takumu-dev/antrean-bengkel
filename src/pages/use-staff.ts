import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { StaffRecord } from "../shared/staff-record.ts";
import { fetchStaff } from "./api.ts";
import { startRegularUpdates } from "./regular-updates.ts";
import { updateIntervalMs } from "./use-queue.ts";

export interface LiveStaff {
  /** `undefined` before the first answer of the server. */
  readonly staff: readonly StaffRecord[] | undefined;
  /** Shows a saved change immediately, and not only after the next update. */
  readonly showSavedPerson: (person: StaffRecord) => void;
  /** Asks for the list before the next regular update. */
  readonly update: () => Promise<void>;
}

/** The staff from the server, with regular updates, because a second owner can change it too. */
export function useStaff(): LiveStaff {
  const [staff, setStaff] = useState<readonly StaffRecord[]>();
  const newestRequestRef = useRef(0);
  // An answer to an earlier request is older than the data on the screen.
  const firstUsefulRequestRef = useRef(0);

  const update = useCallback(async () => {
    newestRequestRef.current += 1;
    const request = newestRequestRef.current;
    const answer = await fetchStaff();
    if (answer === undefined || request < firstUsefulRequestRef.current) return;
    firstUsefulRequestRef.current = request;
    setStaff(answer);
  }, []);

  useEffect(() => startRegularUpdates(() => void update(), updateIntervalMs), [update]);

  const showSavedPerson = useCallback(
    (person: StaffRecord) => {
      firstUsefulRequestRef.current = newestRequestRef.current + 1;
      setStaff((old) => {
        const others = old?.filter(({ id }) => id !== person.id);
        // The removal is complete, so the person is in no list any more.
        if (person.isRemoved && person.jobsToMove.length === 0) return others;
        return others && [...others, person].sort((a, b) => a.id - b.id);
      });
      void update();
    },
    [update],
  );

  return { staff, showSavedPerson, update };
}
