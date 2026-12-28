import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { isOpenState, type JobState } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { numberInFront } from "../../shared/queue-rules.ts";
import { text } from "../text.ts";
import type { Job, JobEvent } from "./job.ts";
import { Question, StatusWord } from "./parts.tsx";
import { formatTime } from "./shop-time.ts";
import { StatusButtons } from "./status-buttons.tsx";

/** The front desk can correct "collected" for this time. Then the job is final. */
const correctionTimeMs = 24 * 60 * 60 * 1000;

interface JobDetailProps {
  readonly job: Job;
  readonly jobs: readonly Job[];
  readonly now: Date;
  readonly isFrontDesk: boolean;
  /** The front desk, or the repair mechanic of this job. */
  readonly canChangeStatus: boolean;
  readonly correctAddress: string;
  readonly qrCodeAddress: string;
  readonly onChangeStatus: (status: JobState) => void;
}

export function JobDetail(props: JobDetailProps): JSX.Element {
  const { job, jobs, now, isFrontDesk, canChangeStatus, onChangeStatus } = props;
  const [asks, setAsks] = useState(false);
  const plate = formatPlate(job.plate);
  const inFront = numberInFront(job, jobs);
  const canUndoCollection =
    job.status === "collected" &&
    job.closingTime !== null &&
    now.getTime() - job.closingTime.getTime() < correctionTimeMs;

  return (
    <>
      <p class="screen-title">{text.job.title}</p>
      <h1 class="plate">{plate}</h1>
      <p role="status">
        <StatusWord status={job.status} />
      </p>
      {inFront !== null && <p>{text.inFront(inFront)}</p>}
      {canChangeStatus && (
        <StatusButtons status={job.status} isFrontDesk={isFrontDesk} onChange={onChangeStatus} />
      )}

      <dl class="data">
        <dt>{text.customerName}</dt>
        <dd>{job.customerName ?? text.job.nameDeleted}</dd>
        <dt>{text.problem}</dt>
        <dd>{job.problem}</dd>
        <dt>{text.job.namedMechanic}</dt>
        <dd>{job.namedMechanic?.name ?? text.jobForm.anyMechanic}</dd>
        <dt>{text.job.repairMechanic}</dt>
        <dd>{job.repairMechanic?.name ?? text.job.nobodyYet}</dd>
      </dl>

      {isFrontDesk && isOpenState(job.status) && (
        <>
          <a class="button second" href={props.qrCodeAddress}>
            {text.job.showQrCode}
          </a>
          <a class="button second" href={props.correctAddress}>
            {text.job.correct}
          </a>
          <button
            type="button"
            class="danger"
            onClick={() => {
              setAsks(true);
            }}
          >
            {text.job.cancel}
          </button>
        </>
      )}
      {isFrontDesk && canUndoCollection && (
        <button
          type="button"
          class="second"
          onClick={() => {
            onChangeStatus("ready");
          }}
        >
          {text.job.backToReady}
        </button>
      )}

      <h2>{text.job.history}</h2>
      <ol class="history">
        {job.history.map((event, index) => (
          <li key={index}>
            <strong>{describe(event)}</strong>
            <span>{`${formatTime(event.time)} · ${event.staffName}`}</span>
          </li>
        ))}
      </ol>

      {asks && (
        <Question
          question={text.job.cancelQuestion(plate)}
          yes={text.job.yesCancel}
          no={text.job.noCancel}
          onYes={() => {
            setAsks(false);
            onChangeStatus("cancelled");
          }}
          onNo={() => {
            setAsks(false);
          }}
        />
      )}
    </>
  );
}

function describe({ change }: JobEvent): string {
  if (change === "added") return text.job.added;
  if (change === "corrected") return text.job.corrected;
  return text.status[change];
}
