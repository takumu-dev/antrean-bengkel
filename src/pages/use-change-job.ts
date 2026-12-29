import { useState } from "preact/hooks";
import type { CorrectionRequest, StaffJob, StatusChange } from "../shared/job.ts";
import { formatPlate } from "../shared/plate.ts";
import type { StaffName } from "../shared/staff.ts";
import {
  cancelJob,
  changeMechanic,
  changeStatus,
  correctJob,
  returnJob,
  type ChangeMechanicResult,
  type ChangeStatusResult,
  type FrontDeskChangeResult,
} from "./api.ts";
import { text } from "./text.ts";
import { findNewestJob, type LiveQueue } from "./use-queue.ts";
import { useShortTime } from "./use-short-time.ts";

type ChangeKind = "status" | "mechanic" | "correction" | "cancellation" | "return";

/** One request to the server about one job. */
interface Try {
  readonly job: StaffJob;
  readonly kind: ChangeKind;
  /** What the person wants, to see if the next try is the same change. */
  readonly content: string;
  readonly requestNumber: string;
  /** The person said "yes" to the question of the server. */
  readonly isAccepted: boolean;
}

export type CorrectionData = Omit<CorrectionRequest, "requestNumber" | "version">;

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
  readonly correct: (job: StaffJob, data: CorrectionData) => Promise<FrontDeskChangeResult>;
  readonly cancel: (job: StaffJob) => Promise<FrontDeskChangeResult>;
  /** Without `mechanicId`, the job keeps its mechanic. `null` is "no named mechanic". */
  readonly returnToQueue: (
    job: StaffJob,
    acceptsSecondJob: boolean,
    mechanicId: number | null | undefined,
  ) => Promise<FrontDeskChangeResult>;
}

/**
 * Use this in a part of the page that always stays, so that the failed try is not lost with its
 * screen.
 */
export function useChangeJob(person: StaffName, queue: LiveQueue): ChangeOfJob {
  /**
   * The last try of each job without an answer. The server possibly did what it asked. The newest one
   * is first.
   */
  const [failedTries, setFailedTries] = useState<readonly Try[]>([]);
  /** The person must know why the server did not make the change. */
  const [refusal, setRefusal] = useShortTime<string>();

  async function save<
    Result extends ChangeStatusResult | ChangeMechanicResult | FrontDeskChangeResult,
  >(
    {
      job,
      kind,
      isAccepted,
      ...change
    }: Omit<Try, "content" | "requestNumber"> & {
      readonly content: unknown;
    },
    send: (thisTry: Try) => Promise<Result>,
  ): Promise<Result> {
    const content = JSON.stringify(change.content);
    const failed = failedTries.find(
      (other) =>
        other.job.id === job.id &&
        other.job.version === job.version &&
        other.kind === kind &&
        other.content === content,
    );
    const thisTry: Try = {
      job,
      kind,
      content,
      // The server does a request with the same number one time only.
      requestNumber: failed?.requestNumber ?? crypto.randomUUID(),
      isAccepted: isAccepted || failed?.isAccepted === true,
    };
    setRefusal(undefined);
    const result = await send(thisTry);
    setFailedTries((old) => [
      ...(result.outcome === "not_saved" ? [thisTry] : []),
      ...old.filter((other) => other.job.id !== job.id),
    ]);
    if (result.outcome === "changed" || result.outcome === "job_changed") {
      queue.showSavedJob(result.job, result.outcome === "changed" && kind === "mechanic");
    }
    setRefusal(describeRefusal(thisTry, result));
    // The lists on this page are too old.
    if (
      result.outcome === "mechanic_unavailable" ||
      result.outcome === "not_permitted" ||
      result.outcome === "too_late"
    ) {
      void queue.update();
    }
    return result;
  }

  /** If only the answer was lost, the list gets a newer version of the job, or a closed job leaves it. */
  function isStillFailed({ job }: Try): boolean {
    // Without a list, nobody knows, so the person must see the message.
    if (queue.data === undefined) return true;
    const listed = findNewestJob(queue.data, job.id);
    return listed !== undefined && listed.version <= job.version;
  }

  const failedTry = failedTries.find(isStillFailed);
  return {
    message: refusal ?? (failedTry && describeFailedTry(failedTry)),
    changeStatus: (job, change, acceptsOneMore) =>
      save(
        { job, kind: "status", content: change, isAccepted: acceptsOneMore },
        ({ requestNumber, isAccepted }) => {
          const { version } = job;
          const request = { requestNumber, version, change, acceptsOneMore: isAccepted };
          return changeStatus(job.id, request, person.id);
        },
      ),
    changeMechanic: (job, mechanicId) =>
      save({ job, kind: "mechanic", content: mechanicId, isAccepted: false }, ({ requestNumber }) =>
        changeMechanic(job.id, { requestNumber, version: job.version, mechanicId }, person.id),
      ),
    correct: (job, data) =>
      save({ job, kind: "correction", content: data, isAccepted: false }, ({ requestNumber }) =>
        correctJob(job.id, { requestNumber, version: job.version, ...data }, person.id),
      ),
    cancel: (job) =>
      save({ job, kind: "cancellation", content: {}, isAccepted: false }, ({ requestNumber }) =>
        cancelJob(job.id, { requestNumber, version: job.version }, person.id),
      ),
    returnToQueue: (job, acceptsSecondJob, mechanicId) => {
      const mechanic = mechanicId === undefined ? {} : { mechanicId };
      return save(
        { job, kind: "return", content: mechanic, isAccepted: acceptsSecondJob },
        ({ requestNumber, isAccepted }) => {
          const { version } = job;
          const request = { requestNumber, version, acceptsSecondJob: isAccepted, ...mechanic };
          return returnJob(job.id, request, person.id);
        },
      );
    },
  };
}

/** Returns `undefined` if the page itself shows what happened. */
function describeRefusal(
  { job, kind }: Try,
  result: ChangeStatusResult | ChangeMechanicResult | FrontDeskChangeResult,
): string | undefined {
  if (result.outcome === "job_changed" && result.job.status === "collected" && kind !== "return") {
    return text.job.alreadyCollected;
  }
  // After a new status, the page shows the new buttons. Each other change goes away with its screen.
  return (result.outcome === "job_changed" && kind !== "status") ||
    result.outcome === "not_permitted"
    ? text.moveJob.changedFirst(formatPlate(job.plate))
    : undefined;
}

function describeFailedTry({ job, kind }: Try): string {
  if (kind === "correction") return text.notSaved;
  const plate = formatPlate(job.plate);
  return kind === "mechanic" ? text.moveJob.notSaved(plate) : text.job.notSaved(plate);
}
