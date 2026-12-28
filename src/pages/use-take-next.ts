import { useEffect, useState } from "preact/hooks";
import { isOpenState, type QueueJob, type StaffJob, type TakeNextRequest } from "../shared/job.ts";
import type { StaffName } from "../shared/staff.ts";
import { takeNextJob } from "./api.ts";
import type { LiveQueue } from "./use-queue.ts";

/** The server possibly did this request, but the phone got no answer. */
interface FailedTry {
  readonly mechanicId: number;
  readonly request: TakeNextRequest;
  /** The jobs of the mechanic before the first try. */
  readonly jobIdsBefore: readonly number[];
}

export interface TakeNext {
  readonly hasFailed: (mechanic: StaffName) => boolean;
  /** Returns the job that the mechanic still has in repair, if the app must ask about it first. */
  readonly takeNext: (
    mechanic: StaffName,
    acceptsOneMore: boolean,
  ) => Promise<QueueJob | undefined>;
}

/**
 * Use this in a part of the page that always stays. If the failed try is lost with its screen, the
 * next tap can take a second job.
 */
export function useTakeNext(queue: LiveQueue): TakeNext {
  const [failedTry, setFailedTry] = useState<FailedTry>();
  const jobs = queue.data?.jobs;

  // If only the answer was lost, the new job comes with an update of the list. Then the try is not
  // a failure, and the next tap is for a different job. This is final: later, the job can go to a
  // different mechanic.
  useEffect(() => {
    if (failedTry === undefined || jobs === undefined) return;
    const { mechanicId, jobIdsBefore } = failedTry;
    if (idsOfOwnJobs(mechanicId, jobs).some((id) => !jobIdsBefore.includes(id))) {
      setFailedTry(undefined);
    }
  }, [failedTry, jobs]);

  async function takeNext(
    mechanic: StaffName,
    acceptsOneMore: boolean,
  ): Promise<QueueJob | undefined> {
    // The server does a request with the same number one time only.
    const thisTry =
      failedTry?.mechanicId === mechanic.id
        ? failedTry
        : {
            mechanicId: mechanic.id,
            request: { requestNumber: crypto.randomUUID(), acceptsOneMore },
            jobIdsBefore: idsOfOwnJobs(mechanic.id, jobs ?? []),
          };
    const result = await takeNextJob(thisTry.request, mechanic.id);
    setFailedTry(result.outcome === "not_saved" ? thisTry : undefined);
    if (result.outcome === "taken") queue.showSavedJob(result.job);
    if (result.outcome === "no_job_waits") queue.showJobs(result.jobs);
    return result.outcome === "has_job_in_repair" ? result.job : undefined;
  }

  return { hasFailed: (mechanic) => failedTry?.mechanicId === mechanic.id, takeNext };
}

/**
 * Only open jobs count. The page can get an old closed job at any time, and that must not look like
 * the job of a lost answer.
 */
function idsOfOwnJobs(mechanicId: number, jobs: readonly StaffJob[]): readonly number[] {
  return jobs
    .filter(
      ({ status, repairMechanic }) => isOpenState(status) && repairMechanic?.id === mechanicId,
    )
    .map(({ id }) => id);
}
