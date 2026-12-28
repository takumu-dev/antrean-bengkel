import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { JobState } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { text } from "../text.ts";
import { jobsToTake, type Job } from "./job.ts";
import { Question, StatusWord } from "./parts.tsx";
import { StatusButtons } from "./status-buttons.tsx";

interface MyWorkProps {
  readonly mechanic: string;
  readonly jobs: readonly Job[];
  readonly onTakeNext: () => void;
  readonly onChangeStatus: (jobId: number, status: JobState) => void;
}

export function MyWork({ mechanic, jobs, onTakeNext, onChangeStatus }: MyWorkProps): JSX.Element {
  const [asks, setAsks] = useState(false);
  const ownJobs = jobs.filter((job) => job.repairMechanic === mechanic);
  // The job that the mechanic does now is at the top.
  const myJobs = [
    ...ownJobs.filter((job) => job.status === "in_repair"),
    ...ownJobs.filter((job) => job.status === "waiting_for_parts"),
  ];
  // A job that waits for parts causes no question, because the mechanic is free.
  const jobInRepair = myJobs.find((job) => job.status === "in_repair");
  const jobsForMe = jobsToTake(mechanic, jobs).length;
  const jobsForOthers = jobs.filter((job) => job.status === "waiting").length - jobsForMe;

  return (
    <>
      <h1>{text.myWork.title}</h1>
      {jobsForMe > 0 ? (
        <>
          <button
            type="button"
            class="main-action"
            onClick={() => {
              if (jobInRepair === undefined) onTakeNext();
              else setAsks(true);
            }}
          >
            {text.myWork.takeNext}
          </button>
          <p>{text.myWork.waitingForYou(jobsForMe)}</p>
        </>
      ) : (
        <p>
          {text.myWork.nothingWaits}
          {jobsForOthers > 0 && ` ${text.myWork.waitingForOthers(jobsForOthers)}`}
        </p>
      )}

      {myJobs.length === 0 && <p>{text.myWork.noJobs}</p>}
      {myJobs.map((job) => (
        <article key={job.id} class={`card ${job.status}`} aria-label={formatPlate(job.plate)}>
          <h2 class="plate">{formatPlate(job.plate)}</h2>
          <StatusWord status={job.status} />
          <span>{job.problem}</span>
          <StatusButtons
            status={job.status}
            isFrontDesk={false}
            onChange={(status) => {
              onChangeStatus(job.id, status);
            }}
          />
        </article>
      ))}

      {asks && jobInRepair !== undefined && (
        <Question
          question={text.myWork.takeOneMore(formatPlate(jobInRepair.plate))}
          yes={text.myWork.yes}
          onYes={() => {
            setAsks(false);
            onTakeNext();
          }}
          onNo={() => {
            setAsks(false);
          }}
        />
      )}
    </>
  );
}
