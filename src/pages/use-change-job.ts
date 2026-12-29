import { useState } from "preact/hooks";
import type {
  MechanicChangeRequest,
  StaffJob,
  StatusChange,
  StatusChangeRequest,
} from "../shared/job.ts";
import { formatPlate } from "../shared/plate.ts";
import type { StaffName } from "../shared/staff.ts";
import {
  changeMechanic,
  changeStatus,
  type ChangeMechanicResult,
  type ChangeStatusResult,
} from "./api.ts";
import { text } from "./text.ts";
import type { LiveQueue } from "./use-queue.ts";
import { useShortTime } from "./use-short-time.ts";

/** The server possibly did this request, but the phone got no answer. */
interface FailedTry {
  readonly job: StaffJob;
  readonly request: StatusChangeRequest | MechanicChangeRequest;
}

export interface ChangeOfJob {
  /** What the person must know about the last change. */
  readonly message: string | undefined;
  readonly changeStatus: (
    job: StaffJob,
    change: StatusChange,
    acceptsOneMore: boolean,
  ) => Promise<ChangeStatusResult>;
  /** `null` removes the named mechanic. */
  readonly changeMechanic: (
    job: StaffJob,
    mechanicId: number | null,
  ) => Promise<ChangeMechanicResult>;
}

/**
 * Use this in a part of the page that always stays, so that the failed try is not lost with its
 * screen.
 */
export function useChangeJob(person: StaffName, queue: LiveQueue): ChangeOfJob {
  /** The last failed try of each job. The newest one is first. */
  const [failedTries, setFailedTries] = useState<readonly FailedTry[]>([]);
  /** The person must know that another change was first. */
  const [refusal, setRefusal] = useShortTime<string>();

  function findFailedRequest(job: StaffJob): FailedTry["request"] | undefined {
    return failedTries.find(
      (failedTry) => failedTry.job.id === job.id && failedTry.request.version === job.version,
    )?.request;
  }

  function finish(
    { job, request }: FailedTry,
    result: ChangeStatusResult | ChangeMechanicResult,
  ): void {
    setFailedTries((old) => [
      ...(result.outcome === "not_saved" ? [{ job, request }] : []),
      ...old.filter((failedTry) => failedTry.job.id !== job.id),
    ]);
    if (result.outcome === "changed" || result.outcome === "job_changed") {
      const hasNewMechanic = result.outcome === "changed" && "mechanicId" in request;
      queue.showSavedJob(result.job, hasNewMechanic);
    }
    if (result.outcome === "job_changed" && result.job.status === "collected") {
      setRefusal(text.job.alreadyCollected);
    } else if (
      "mechanicId" in request &&
      (result.outcome === "job_changed" || result.outcome === "not_permitted")
    ) {
      // The job leaves the page of the person, as after a saved change.
      setRefusal(text.moveJob.changedFirst(formatPlate(job.plate)));
    }
  }

  async function saveStatus(
    job: StaffJob,
    change: StatusChange,
    acceptsOneMore: boolean,
  ): Promise<ChangeStatusResult> {
    const failed = findFailedRequest(job);
    // The server does a request with the same number one time only.
    const request =
      failed !== undefined && "change" in failed && failed.change === change
        ? failed
        : { requestNumber: crypto.randomUUID(), change, version: job.version, acceptsOneMore };
    setRefusal(undefined);
    const result = await changeStatus(job.id, request, person.id);
    finish({ job, request }, result);
    return result;
  }

  async function saveMechanic(
    job: StaffJob,
    mechanicId: number | null,
  ): Promise<ChangeMechanicResult> {
    const failed = findFailedRequest(job);
    const request =
      failed !== undefined && "mechanicId" in failed && failed.mechanicId === mechanicId
        ? failed
        : { requestNumber: crypto.randomUUID(), mechanicId, version: job.version };
    setRefusal(undefined);
    const result = await changeMechanic(job.id, request, person.id);
    finish({ job, request }, result);
    // The lists on this page are too old.
    if (result.outcome === "mechanic_unavailable" || result.outcome === "not_permitted") {
      void queue.update();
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

  function describe({ job, request }: FailedTry): string {
    const plate = formatPlate(job.plate);
    return "mechanicId" in request ? text.moveJob.notSaved(plate) : text.job.notSaved(plate);
  }

  const failedTry = failedTries.find(isStillFailed);
  const message = refusal ?? (failedTry && describe(failedTry));
  return { message, changeStatus: saveStatus, changeMechanic: saveMechanic };
}
