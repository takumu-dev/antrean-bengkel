import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { QueueJob } from "../shared/job.ts";
import { fetchJobs } from "./api.ts";
import { startRegularUpdates } from "./regular-updates.ts";

export const updateIntervalMs = 10_000;

/** One failed update is common on a phone, and the next one is soon. */
const failuresOfLostConnection = 2;

interface QueueData {
  readonly jobs: readonly QueueJob[];
  readonly updateTime: Date;
}

export interface LiveQueue {
  /** `undefined` before the first answer of the server. */
  readonly data: QueueData | undefined;
  readonly isConnectionLost: boolean;
  /** Shows a saved job immediately, and not only after the next update. */
  readonly showSavedJob: (job: QueueJob) => void;
  /** Shows the list that came with a different answer of the server. */
  readonly showJobs: (jobs: readonly QueueJob[]) => void;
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
    const jobs = await fetchJobs();
    if (request < firstUsefulRequestRef.current) return;
    if (jobs === undefined) {
      setFailures((count) => count + 1);
      return;
    }
    firstUsefulRequestRef.current = request;
    setFailures(0);
    setData({ jobs, updateTime: new Date() });
  }, []);

  useEffect(() => startRegularUpdates(() => void update(), updateIntervalMs), [update]);

  const showSavedJob = useCallback(
    (job: QueueJob) => {
      firstUsefulRequestRef.current = newestRequestRef.current + 1;
      setData(
        (old) =>
          old && {
            ...old,
            jobs: [...old.jobs.filter(({ id }) => id !== job.id), job].sort((a, b) => a.id - b.id),
          },
      );
      void update();
    },
    [update],
  );

  const showJobs = useCallback((jobs: readonly QueueJob[]) => {
    firstUsefulRequestRef.current = newestRequestRef.current + 1;
    setFailures(0);
    setData({ jobs, updateTime: new Date() });
  }, []);

  return { data, isConnectionLost: failures >= failuresOfLostConnection, showSavedJob, showJobs };
}
