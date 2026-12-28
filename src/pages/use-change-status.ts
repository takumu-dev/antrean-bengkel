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

function isTryOf(failedTry: FailedTry, person: StaffName, job: StaffJob): boolean {
  return failedTry.staffId === person.id && failedTry.job.id === job.id;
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
  /** The last failed try of each job and person. The newest one is first. */
  const [failedTries, setFailedTries] = useState<readonly FailedTry[]>([]);
  /** The person who must know that the job is already collected. */
  const [lateStaffId, setLateStaffId] = useState<number>();

  useEffect(() => {
    if (lateStaffId === undefined) return undefined;
    const timer = window.setTimeout(() => {
      setLateStaffId(undefined);
    }, messageMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [lateStaffId]);

  async function change(
    person: StaffName,
    job: StaffJob,
    newChange: StatusChange,
    acceptsOneMore: boolean,
  ): Promise<ChangeStatusResult> {
    const sameTry = failedTries.find(
      (failedTry) =>
        isTryOf(failedTry, person, job) &&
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
    setLateStaffId(undefined);
    const result = await changeStatus(job.id, request, person.id);
    setFailedTries((old) => [
      ...(result.outcome === "not_saved" ? [{ staffId: person.id, job, request }] : []),
      ...old.filter((failedTry) => !isTryOf(failedTry, person, job)),
    ]);
    if (result.outcome === "changed" || result.outcome === "job_changed") {
      queue.showSavedJob(result.job);
    }
    if (result.outcome === "job_changed" && result.job.status === "collected") {
      setLateStaffId(person.id);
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

  function messageFor(person: StaffName): string | undefined {
    if (lateStaffId === person.id) return text.job.alreadyCollected;
    const failedTry = failedTries.find(
      (other) => other.staffId === person.id && isStillFailed(other),
    );
    return failedTry && text.job.notSaved(formatPlate(failedTry.job.plate));
  }

  return { messageFor, changeStatus: change };
}
