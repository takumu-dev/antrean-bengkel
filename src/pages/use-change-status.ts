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
  readonly staffId: number;
  readonly job: StaffJob;
  readonly request: StatusChangeRequest;
}

export interface ChangeOfStatus {
  /** What the person must know about the last change. */
  readonly messageFor: (person: StaffName) => string | undefined;
  readonly changeStatus: (
    person: StaffName,
    job: StaffJob,
    change: StatusChange,
    acceptsOneMore: boolean,
  ) => Promise<ChangeStatusResult>;
}

/**
 * Use this in a part of the page that always stays, so that the failed try is not lost with its
 * screen.
 */
export function useChangeStatus(queue: LiveQueue): ChangeOfStatus {
  const [failedTry, setFailedTry] = useState<FailedTry>();
  const [isAlreadyCollected, setIsAlreadyCollected] = useState(false);

  useEffect(() => {
    if (!isAlreadyCollected) return undefined;
    const timer = window.setTimeout(() => {
      setIsAlreadyCollected(false);
    }, messageMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isAlreadyCollected]);

  async function change(
    person: StaffName,
    job: StaffJob,
    newChange: StatusChange,
    acceptsOneMore: boolean,
  ): Promise<ChangeStatusResult> {
    const isSameTry =
      failedTry?.staffId === person.id &&
      failedTry.job.id === job.id &&
      failedTry.request.version === job.version &&
      failedTry.request.change === newChange;
    // The server does a request with the same number one time only.
    const request = isSameTry
      ? failedTry.request
      : {
          requestNumber: crypto.randomUUID(),
          change: newChange,
          version: job.version,
          acceptsOneMore,
        };
    setIsAlreadyCollected(false);
    const result = await changeStatus(job.id, request, person.id);
    setFailedTry(result.outcome === "not_saved" ? { staffId: person.id, job, request } : undefined);
    if (result.outcome === "changed" || result.outcome === "job_changed") {
      queue.showSavedJob(result.job);
    }
    setIsAlreadyCollected(result.outcome === "job_changed" && result.job.status === "collected");
    return result;
  }

  function messageFor(person: StaffName): string | undefined {
    if (isAlreadyCollected) return text.job.alreadyCollected;
    if (failedTry?.staffId !== person.id) return undefined;
    const { job } = failedTry;
    // If only the answer was lost, the job comes with a new version. Then the try is not a failure.
    const isSameJob = queue.data?.jobs.some(
      ({ id, version }) => id === job.id && version === job.version,
    );
    return isSameJob === true ? text.job.notSaved(formatPlate(job.plate)) : undefined;
  }

  return { messageFor, changeStatus: change };
}
