import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { JobState } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { jobsToTake } from "../../shared/queue-rules.ts";
import type { StaffName } from "../../shared/staff.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { Job } from "./job.ts";
import { Question, StatusWord } from "./parts.tsx";
import { StatusButtons } from "./status-buttons.tsx";

type WorkJob = Pick<
  Job,
  "id" | "plate" | "problem" | "status" | "namedMechanic" | "repairMechanic"
>;

export type TakeResult =
  | { readonly outcome: "taken" | "no_job_waits" | "not_saved" }
  | { readonly outcome: "has_job_in_repair"; readonly job: Pick<Job, "plate"> };

export interface TakeOptions {
  /** The mechanic knows that they still have a job in repair. */
  readonly acceptsOneMore: boolean;
  /** The mechanic tries again after a failure, or answers the question. */
  readonly isSameTry: boolean;
}

interface MyWorkProps {
  readonly mechanic: StaffName;
  readonly jobs: readonly WorkJob[];
  readonly onTakeNext: (options: TakeOptions) => TakeResult | Promise<TakeResult>;
  /** Without this function, the jobs have no buttons. */
  readonly onChangeStatus?: (jobId: number, status: JobState) => void;
}

type TakeState =
  | { readonly step: "ready" | "taking" }
  | { readonly step: "asking"; readonly plate: string }
  /** The jobs that this mechanic had before the failed try. */
  | { readonly step: "not_saved"; readonly jobIdsBefore: readonly number[] };

export function MyWork({ mechanic, jobs, onTakeNext, onChangeStatus }: MyWorkProps): JSX.Element {
  const [state, setState] = useState<TakeState>({ step: "ready" });
  const ownJobs = jobs.filter((job) => job.repairMechanic?.id === mechanic.id);
  // The job that the mechanic does now is at the top.
  const myJobs = [
    ...ownJobs.filter((job) => job.status === "in_repair"),
    ...ownJobs.filter((job) => job.status === "waiting_for_parts"),
  ];
  const jobsForMe = jobsToTake(mechanic.id, jobs).length;
  const waitingJobs = jobs.filter((job) => job.status === "waiting").length;
  // If only the answer was lost, the new job comes with an update of the list. Then the try is not
  // a failure, and the next tap is for a different job.
  const hasFailed =
    state.step === "not_saved" && ownJobs.every(({ id }) => state.jobIdsBefore.includes(id));

  async function takeNext(options: TakeOptions): Promise<void> {
    const jobIdsBefore = ownJobs.map(({ id }) => id);
    setState({ step: "taking" });
    const result = await onTakeNext(options);
    ignoreTaps();
    if (result.outcome === "has_job_in_repair") {
      setState({ step: "asking", plate: result.job.plate });
    } else if (result.outcome === "not_saved") {
      setState({ step: "not_saved", jobIdsBefore });
    } else {
      setState({ step: "ready" });
    }
  }

  return (
    <>
      <h1>{text.myWork.title}</h1>
      {jobsForMe > 0 ? (
        <>
          <button
            type="button"
            class="main-action"
            disabled={state.step === "taking"}
            onClick={() => void takeNext({ acceptsOneMore: false, isSameTry: hasFailed })}
          >
            {state.step === "taking" ? text.myWork.saving : text.myWork.takeNext}
          </button>
          {hasFailed && (
            <p class="error" role="alert">
              {text.myWork.notSaved}
            </p>
          )}
          <p>{text.myWork.waitingForYou(jobsForMe)}</p>
        </>
      ) : (
        <p>
          {text.myWork.nothingWaits}
          {/* No job waits for this mechanic, so all of them are for others. */}
          {waitingJobs > 0 && ` ${text.myWork.waitingForOthers(waitingJobs)}`}
        </p>
      )}

      {myJobs.length === 0 && <p>{text.myWork.noJobs}</p>}
      {myJobs.map((job) => (
        <article key={job.id} class={`card ${job.status}`} aria-label={formatPlate(job.plate)}>
          <h2 class="plate">{formatPlate(job.plate)}</h2>
          <StatusWord status={job.status} />
          <span>{job.problem}</span>
          {onChangeStatus !== undefined && (
            <StatusButtons
              status={job.status}
              isFrontDesk={false}
              onChange={(status) => {
                onChangeStatus(job.id, status);
              }}
            />
          )}
        </article>
      ))}

      {state.step === "asking" && (
        <Question
          question={text.myWork.takeOneMore(formatPlate(state.plate))}
          yes={text.myWork.yes}
          onYes={() => void takeNext({ acceptsOneMore: true, isSameTry: true })}
          onNo={() => {
            setState({ step: "ready" });
          }}
        />
      )}
    </>
  );
}
