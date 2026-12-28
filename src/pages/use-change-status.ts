import { useEffect, useState } from "preact/hooks";
import type { StaffJob, StatusChange, StatusChangeRequest } from "../shared/job.ts";
import { formatPlate } from "../shared/plate.ts";
import type { StaffName } from "../shared/staff.ts";
import { changeStatus, type ChangeStatusResult } from "./api.ts";
import { text } from "./text.ts";
import type { LiveQueue } from "./use-queue.ts";

const messageMs = 10_000;

/** The server possibly did this request, but the phone got no answer. */
interface FailedTry {
  readonly job: StaffJob;
  readonly request: StatusChangeRequest;
}

export interface ChangeOfStatus {
  /** What the person must know about the last change. */
  readonly message: string | undefined;
  readonly changeStatus: (
    job: StaffJob,
    change: StatusChange,
    acceptsOneMore: boolean,
  ) => Promise<ChangeStatusResult>;
}

/**
 * Use this in a part of the page that always stays, so that the failed try is not lost with its
 * screen.
 */
export function useChangeStatus(person: StaffName, queue: LiveQueue): ChangeOfStatus {
  /** The last failed try of each job. The newest one is first. */
  const [failedTries, setFailedTries] = useState<readonly FailedTry[]>([]);
  /** The person must know that the job is already collected. */
  const [isTooLate, setIsTooLate] = useState(false);

  useEffect(() => {
    if (!isTooLate) return undefined;
    const timer = window.setTimeout(() => {
      setIsTooLate(false);
    }, messageMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isTooLate]);

  async function change(
    job: StaffJob,
    newChange: StatusChange,
    acceptsOneMore: boolean,
  ): Promise<ChangeStatusResult> {
    const sameTry = failedTries.find(
      (failedTry) =>
        failedTry.job.id === job.id &&
        failedTry.request.version === job.version &&
        failedTry.request.change === newChange,
    );
    // The server does a request with the same number one time only.
    const request = sameTry?.request ?? {
      requestNumber: crypto.randomUUID(),
      change: newChange,
      version: job.version,
      acceptsOneMore,
    };
    setIsTooLate(false);
    const result = await changeStatus(job.id, request, person.id);
    setFailedTries((old) => [
      ...(result.outcome === "not_saved" ? [{ job, request }] : []),
      ...old.filter((failedTry) => failedTry.job.id !== job.id),
    ]);
    if (result.outcome === "changed" || result.outcome === "job_changed") {
      queue.showSavedJob(result.job);
    }
    if (result.outcome === "job_changed" && result.job.status === "collected") {
      setIsTooLate(true);
    }
    return result;
  }

  /** If only the answer was lost, the list gets a newer version of the job, or a closed job leaves it. */
  function isStillFailed({ job }: FailedTry): boolean {
    // Without a list, nobody knows, so the person must see the message.
    if (queue.data === undefined) return true;
    const listed = queue.data.jobs.find(({ id }) => id === job.id);
    return listed !== undefined && listed.version <= job.version;
  }

  const failedTry = failedTries.find(isStillFailed);
  const message = isTooLate
    ? text.job.alreadyCollected
    : failedTry && text.job.notSaved(formatPlate(failedTry.job.plate));
  return { message, changeStatus: change };
}
