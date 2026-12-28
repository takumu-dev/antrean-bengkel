import { useEffect, useRef } from "preact/hooks";
import { fetchJob } from "./api.ts";
import type { LiveQueue } from "./use-queue.ts";

/**
 * "Pekerjaan saya" keeps the card of a job that another person closed, but the list of the server has
 * open jobs only. This gets the new state of such a job. If a request fails, the next update of the
 * list tries again.
 */
export function useClosedJobs(mechanicId: number, { data, showSavedJob }: LiveQueue): void {
  const ownIdsRef = useRef(new Set<number>());
  const jobs = data?.jobs;

  useEffect(() => {
    if (jobs === undefined) return;
    for (const { id, repairMechanic } of jobs) {
      if (repairMechanic?.id === mechanicId) ownIdsRef.current.add(id);
    }
    async function update(jobId: number): Promise<void> {
      const job = await fetchJob(jobId);
      if (job !== undefined && job !== "unknown") showSavedJob(job);
    }
    for (const id of ownIdsRef.current) {
      if (!jobs.some((job) => job.id === id)) void update(id);
    }
  }, [mechanicId, jobs, showSavedJob]);
}
