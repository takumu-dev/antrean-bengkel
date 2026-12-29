import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { isOpenState, type QueueJob, type StaffJob } from "../shared/job.ts";
import type { StaffName } from "../shared/staff.ts";
import { fetchQueue } from "./api.ts";
import { startRegularUpdates } from "./regular-updates.ts";

export const updateIntervalMs = 10_000;

/** One failed update is common on a phone, and the next one is soon. */
export const failuresOfLostConnection = 2;

interface QueueData {
  /** The open jobs, and the closed jobs that the page knows from other answers of the server. */
  readonly jobs: readonly StaffJob[];
  /** The numbers of the jobs that need another mechanic. */
  readonly jobIdsToMove: readonly number[];
  /** The mechanics who can get a job. */
  readonly mechanics: readonly StaffName[];
  /** The closed jobs that the front desk can open again. The newest one is first. */
  readonly returnableJobs: readonly StaffJob[];
  readonly updateTime: Date;
}

export interface LiveQueue {
  /** `undefined` before the first answer of the server. */
  readonly data: QueueData | undefined;
  readonly isConnectionLost: boolean;
  /** Shows a saved job immediately, and not only after the next update. */
  readonly showSavedJob: (job: StaffJob, hasNewMechanic?: boolean) => void;
  /** Shows the list that came with a different answer of the server. */
  readonly showJobs: (jobs: readonly QueueJob[]) => void;
  /** Asks for the list before the next regular update. */
  readonly update: () => Promise<void>;
}

/** The open jobs from the server, with regular updates. */
export function useQueue(): LiveQueue {
  const [data, setData] = useState<QueueData>();
  const [failures, setFailures] = useState(0);
  const newestRequestRef = useRef(0);
  // An answer to an earlier request is older than the data on the screen.
  const firstUsefulRequestRef = useRef(0);

  const update = useCallback(async () => {
    newestRequestRef.current += 1;
    const request = newestRequestRef.current;
    const answer = await fetchQueue();
    if (request < firstUsefulRequestRef.current) return;
    if (answer === undefined) {
      setFailures((count) => count + 1);
      return;
    }
    firstUsefulRequestRef.current = request;
    setFailures(0);
    setData((old) => ({
      ...answer,
      jobs: addClosedJobs(answer.jobs, old),
      updateTime: new Date(),
    }));
  }, []);

  useEffect(() => startRegularUpdates(() => void update(), updateIntervalMs), [update]);

  const showSavedJob = useCallback(
    (job: StaffJob, hasNewMechanic = false) => {
      firstUsefulRequestRef.current = newestRequestRef.current + 1;
      setData((old) => {
        if (old === undefined) return undefined;
        const others = old.jobs.filter(({ id }) => id !== job.id);
        const oldJob = findNewestJob(old, job.id);
        // The answer to a request that comes again is older than a change after the first try.
        const newestJob = oldJob !== undefined && oldJob.version > job.version ? oldJob : job;
        const otherReturnableJobs = old.returnableJobs.filter(({ id }) => id !== job.id);
        return {
          ...old,
          jobs: [...others, newestJob].sort((a, b) => a.id - b.id),
          // The server gives a job only to a mechanic who has access.
          jobIdsToMove: old.jobIdsToMove.filter((id) => id !== job.id || !hasNewMechanic),
          returnableJobs: isOpenState(newestJob.status)
            ? otherReturnableJobs
            : [newestJob, ...otherReturnableJobs],
        };
      });
      void update();
    },
    [update],
  );

  const showJobs = useCallback((jobs: readonly QueueJob[]) => {
    firstUsefulRequestRef.current = newestRequestRef.current + 1;
    setFailures(0);
    setData((old) => ({
      jobs: addClosedJobs(jobs, old),
      // Only the regular update brings these lists.
      jobIdsToMove: old?.jobIdsToMove ?? [],
      mechanics: old?.mechanics ?? [],
      returnableJobs: old?.returnableJobs ?? [],
      updateTime: new Date(),
    }));
  }, []);

  const isConnectionLost = failures >= failuresOfLostConnection;
  return { data, isConnectionLost, showSavedJob, showJobs, update };
}

/** Returns `undefined` if the job is in no list, for example because it closed a long time ago. */
export function findNewestJob(
  { jobs, returnableJobs }: Pick<QueueData, "jobs" | "returnableJobs">,
  jobId: number,
): StaffJob | undefined {
  // Both lists can have the job. Then one of them is older.
  return [...jobs, ...returnableJobs]
    .filter(({ id }) => id === jobId)
    .sort((a, b) => b.version - a.version)[0];
}

/** The list of the server has only open jobs, but "Pekerjaan saya" still shows a closed one. */
function addClosedJobs(
  openJobs: readonly QueueJob[],
  old: QueueData | undefined,
): readonly StaffJob[] {
  const closedJobs = (old?.jobs ?? []).filter(
    ({ id, status }) => !isOpenState(status) && !openJobs.some((job) => job.id === id),
  );
  return closedJobs.length === 0 ? openJobs : [...openJobs, ...closedJobs];
}
