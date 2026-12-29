import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { isOpenState, type StatusChange } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { numberInFront, type Place } from "../../shared/queue-rules.ts";
import type { StaffName } from "../../shared/staff.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { Job, JobEvent } from "./job.ts";
import { MoveJob, type MoveJobTo } from "./move-job.tsx";
import { Question, StatusWord } from "./parts.tsx";
import { formatTime } from "./shop-time.ts";
import { StatusButtons, type ChangeStatus } from "./status-buttons.tsx";

/** The front desk can correct "collected" for this time. Then the job is final. */
const correctionTimeMs = 24 * 60 * 60 * 1000;

interface JobDetailProps {
  readonly job: Omit<Job, "readyTime" | "closingTime">;
  /** `undefined` if the page does not know the queue. */
  readonly jobs: readonly Place[] | undefined;
  /** The normal changes that this person can make. */
  readonly changes: readonly StatusChange[];
  /** The page saves a change. */
  readonly isSaving?: boolean;
  readonly onChangeStatus: ChangeStatus;
  /** `undefined` if this person cannot give the job to a different mechanic. */
  readonly move?: MoveProps | undefined;
  /** What only the front desk can do. */
  readonly frontDesk?: FrontDeskProps | undefined;
}

interface MoveProps {
  /** The mechanics who can get a job. */
  readonly mechanics: readonly StaffName[];
  readonly onMove: MoveJobTo;
}

interface FrontDeskProps {
  readonly closingTime: Date | null;
  readonly now: Date;
  readonly correctAddress: string;
  readonly qrCodeAddress: string;
  readonly onCancel: () => void;
  readonly onUndoCollection: () => void;
}

export function JobDetail(props: JobDetailProps): JSX.Element {
  const { job, jobs, changes, isSaving = false, onChangeStatus, move, frontDesk } = props;
  const [asks, setAsks] = useState(false);
  const plate = formatPlate(job.plate);
  const inFront = jobs === undefined ? null : numberInFront(job, jobs);
  const canUndoCollection =
    job.status === "collected" &&
    frontDesk !== undefined &&
    frontDesk.closingTime !== null &&
    frontDesk.now.getTime() - frontDesk.closingTime.getTime() < correctionTimeMs;

  // The second of two fast taps on a card of the queue must not press a button of this page.
  useEffect(() => {
    ignoreTaps();
  }, []);

  return (
    <>
      <p class="screen-title">{text.job.title}</p>
      <h1 class="plate">{plate}</h1>
      <p role="status">
        <StatusWord status={job.status} />
      </p>
      {inFront !== null && <p>{text.inFront(inFront)}</p>}
      <StatusButtons
        plate={job.plate}
        changes={changes}
        isDisabled={isSaving}
        onChange={onChangeStatus}
      />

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
      {move !== undefined && <MoveJob job={job} isSaving={isSaving} {...move} />}

      {frontDesk !== undefined && isOpenState(job.status) && (
        <>
          <a class="button second" href={frontDesk.qrCodeAddress}>
            {text.job.showQrCode}
          </a>
          <a class="button second" href={frontDesk.correctAddress}>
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
      {canUndoCollection && (
        <button type="button" class="second" onClick={frontDesk.onUndoCollection}>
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

      {asks && frontDesk !== undefined && (
        <Question
          question={text.job.cancelQuestion(plate)}
          yes={text.job.yesCancel}
          no={text.job.noCancel}
          onYes={() => {
            setAsks(false);
            frontDesk.onCancel();
          }}
          onNo={() => {
            setAsks(false);
          }}
        />
      )}
    </>
  );
}

function describe({ change, mechanicName }: JobEvent): string {
  if (change === "added") return text.job.added;
  if (change === "corrected") return text.job.corrected;
  if (change === "ready_undone") return text.job.readyUndone;
  if (change === "named_mechanic_changed") {
    return `${text.job.namedMechanic}: ${mechanicName ?? text.jobForm.anyMechanic}`;
  }
  if (change === "repair_mechanic_changed") {
    return `${text.job.repairMechanic}: ${mechanicName ?? text.job.nobodyYet}`;
  }
  return text.status[change];
}
