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

/** The job that the mechanic still has in repair, if the app must ask about it first. */
export type JobToAskAbout = Pick<Job, "plate"> | undefined;

interface MyWorkProps {
  readonly mechanic: StaffName;
  readonly jobs: readonly WorkJob[];
  /** The last try to take a job is not saved. */
  readonly hasFailed?: boolean;
  readonly onTakeNext: (acceptsOneMore: boolean) => JobToAskAbout | Promise<JobToAskAbout>;
  /** Without this function, the jobs have no buttons. */
  readonly onChangeStatus?: (jobId: number, status: JobState) => void;
}

type TakeState =
  { readonly step: "ready" | "taking" } | { readonly step: "asking"; readonly plate: string };

export function MyWork(props: MyWorkProps): JSX.Element {
  const { mechanic, jobs, hasFailed = false, onTakeNext, onChangeStatus } = props;
  const [state, setState] = useState<TakeState>({ step: "ready" });
  const ownJobs = jobs.filter((job) => job.repairMechanic?.id === mechanic.id);
  // The job that the mechanic does now is at the top.
  const myJobs = [
    ...ownJobs.filter((job) => job.status === "in_repair"),
    ...ownJobs.filter((job) => job.status === "waiting_for_parts"),
  ];
  const jobsForMe = jobsToTake(mechanic.id, jobs).length;
  const waitingJobs = jobs.filter((job) => job.status === "waiting").length;

  async function takeNext(acceptsOneMore: boolean): Promise<void> {
    setState({ step: "taking" });
    const jobInRepair = await onTakeNext(acceptsOneMore);
    ignoreTaps();
    setState(
      jobInRepair === undefined ? { step: "ready" } : { step: "asking", plate: jobInRepair.plate },
    );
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
            onClick={() => void takeNext(false)}
          >
            {state.step === "taking" ? text.myWork.saving : text.myWork.takeNext}
          </button>
          {hasFailed && state.step === "ready" && (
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
          onYes={() => void takeNext(true)}
          onNo={() => {
            setState({ step: "ready" });
          }}
        />
      )}
    </>
  );
}
