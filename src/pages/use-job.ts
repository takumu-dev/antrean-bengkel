import { useEffect, useState } from "preact/hooks";
import { isOpenState, type JobWithHistory } from "../shared/job.ts";
import { fetchJob } from "./api.ts";
import { findNewestJob, type LiveQueue } from "./use-queue.ts";

export interface LiveJob {
  /** `undefined` before the first answer, and "unknown" if no job has this number. */
  readonly job: JobWithHistory | "unknown" | undefined;
  readonly show: (job: JobWithHistory) => void;
}

/**
 * One job with its history. The page gets the list of the queue at each update, so it asks for the
 * job only if the list shows that the job is different now.
 */
export function useJob(jobId: number, queue: LiveQueue): LiveJob {
  const [job, setJob] = useState<JobWithHistory | "unknown">();
  const { data } = queue;

  function show(newJob: JobWithHistory): void {
    // A late answer must not replace a newer one. The same version stays the same object, because a new
    // object would start the effect below again.
    setJob((old) =>
      old !== undefined && old !== "unknown" && old.version >= newJob.version ? old : newJob,
    );
  }

  useEffect(() => {
    if (job === "unknown") return;
    if (job !== undefined) {
      if (data === undefined) return;
      const listed = findNewestJob(data, jobId);
      // Only the front desk gets closed jobs, and only for a short time.
      const isNewest =
        listed === undefined ? !isOpenState(job.status) : listed.version <= job.version;
      if (isNewest) return;
    }
    async function update(): Promise<void> {
      const answer = await fetchJob(jobId);
      if (answer === "unknown") setJob(answer);
      else if (answer !== undefined) show(answer);
    }
    void update();
  }, [jobId, job, data]);

  return { job, show };
}
