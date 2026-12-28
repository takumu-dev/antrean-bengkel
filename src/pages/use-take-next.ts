import { useEffect, useState } from "preact/hooks";
import { isOpenState, type QueueJob, type StaffJob, type TakeNextRequest } from "../shared/job.ts";
import type { StaffName } from "../shared/staff.ts";
import { takeNextJob } from "./api.ts";
import type { LiveQueue } from "./use-queue.ts";
import { useShortTime } from "./use-short-time.ts";

/** The server possibly did this request, but the phone got no answer. */
interface FailedTry {
  readonly request: TakeNextRequest;
  /** The jobs of the mechanic before the first try. */
  readonly jobIdsBefore: readonly number[];
}

export interface TakeNext {
  readonly hasFailed: boolean;
  /** The job that the mechanic took in the last 10 seconds. */
  readonly takenJobId: number | undefined;
  /** Returns the job that the mechanic still has in repair, if the app must ask about it first. */
  readonly takeNext: (acceptsOneMore: boolean) => Promise<QueueJob | undefined>;
}

/**
 * Use this in a part of the page that always stays. If the failed try is lost with its screen, the
 * next tap can take a second job.
 */
export function useTakeNext(
  { id: mechanicId }: StaffName,
  queue: LiveQueue,
  isMyWork: boolean,
): TakeNext {
  const [failedTry, setFailedTry] = useState<FailedTry>();
  const [takenJobId, setTakenJobId] = useShortTime<number>(isMyWork);
  /** The job of a lost answer, until "Pekerjaan saya" shows it. */
  const [foundJobId, setFoundJobId] = useState<number>();
  const jobs = queue.data?.jobs;

  // If only the answer was lost, the new job comes with an update of the list. Then the try is not
  // a failure, and the next tap is for a different job. This is final: later, the job can go to a
  // different mechanic.
  useEffect(() => {
    if (failedTry === undefined || jobs === undefined) return;
    const { jobIdsBefore } = failedTry;
    const newJobId = idsOfOwnJobs(mechanicId, jobs).find((id) => !jobIdsBefore.includes(id));
    if (newJobId === undefined) return;
    setFailedTry(undefined);
    setFoundJobId(newJobId);
  }, [mechanicId, failedTry, jobs]);

  useEffect(() => {
    if (!isMyWork || foundJobId === undefined) return;
    setTakenJobId(foundJobId);
    setFoundJobId(undefined);
  }, [isMyWork, foundJobId, setTakenJobId]);

  async function takeNext(acceptsOneMore: boolean): Promise<QueueJob | undefined> {
    // The server does a request with the same number one time only.
    const thisTry = failedTry ?? {
      request: { requestNumber: crypto.randomUUID(), acceptsOneMore },
      jobIdsBefore: idsOfOwnJobs(mechanicId, jobs ?? []),
    };
    setTakenJobId(undefined);
    const result = await takeNextJob(thisTry.request, mechanicId);
    setFailedTry(result.outcome === "not_saved" ? thisTry : undefined);
    if (result.outcome === "taken") {
      queue.showSavedJob(result.job);
      setTakenJobId(result.job.id);
    }
    if (result.outcome === "no_job_waits") queue.showJobs(result.jobs);
    return result.outcome === "has_job_in_repair" ? result.job : undefined;
  }

  return { hasFailed: failedTry !== undefined, takenJobId, takeNext };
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
