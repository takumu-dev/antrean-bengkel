import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { isOpenState, type StatusChange } from "../../shared/job.ts";
import { formatPlate, formatPlateInText } from "../../shared/plate.ts";
import { numberInFront, type Place } from "../../shared/queue-rules.ts";
import type { StaffName } from "../../shared/staff.ts";
import { ignoreTaps, useIgnoreTapsOnNewButtons } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { Job, JobEvent } from "./job.ts";
import { MoveJob, type MoveJobTo } from "./move-job.tsx";
import { Question, StatusWord } from "./parts.tsx";
import { ReturnJob, type ReturnToQueue } from "./return-job.tsx";
import { formatTime } from "./shop-time.ts";
import { StatusButtons, type ChangeStatus } from "./status-buttons.tsx";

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
  readonly correctAddress: string;
  /** `undefined` if the shop has no pages for customers. */
  readonly qrCodeAddress?: string;
  readonly onCancel: () => void | Promise<void>;
  /** `undefined` if the job is open, or if it was already too late when the page opened. */
  readonly returnJob?: ReturnJobProps | "too_late" | undefined;
}

interface ReturnJobProps {
  /** The mechanics who can get a job. */
  readonly mechanics: readonly StaffName[];
  readonly onReturn: ReturnToQueue;
}

export function JobDetail(props: JobDetailProps): JSX.Element {
  const { job, jobs, changes, isSaving = false, onChangeStatus, move, frontDesk } = props;
  const [cancelStep, setCancelStep] = useState<"ready" | "asking" | "saving">("ready");
  const plate = formatPlate(job.plate);
  const inFront = jobs === undefined ? null : numberInFront(job, jobs);
  const isOpen = isOpenState(job.status);
  // Another person can close the job while the question is open.
  if (cancelStep === "asking" && !isOpen) setCancelStep("ready");
  const returnProps = frontDesk?.returnJob === "too_late" ? undefined : frontDesk?.returnJob;
  useIgnoreTapsOnNewButtons(`${job.status} ${String(returnProps !== undefined)}`);

  // The second of two fast taps on a card of the queue must not press a button of this page.
  useEffect(() => {
    ignoreTaps();
  }, []);

  async function cancel(onCancel: FrontDeskProps["onCancel"]): Promise<void> {
    setCancelStep("saving");
    await onCancel();
    ignoreTaps();
    setCancelStep("ready");
  }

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

      {frontDesk !== undefined && isOpen && (
        <>
          {frontDesk.qrCodeAddress !== undefined && (
            <a class="button second" href={frontDesk.qrCodeAddress}>
              {text.job.showQrCode}
            </a>
          )}
          <a class="button second" href={frontDesk.correctAddress}>
            {text.job.correct}
          </a>
          <button
            type="button"
            class="danger"
            disabled={isSaving || cancelStep === "saving"}
            onClick={() => {
              setCancelStep("asking");
            }}
          >
            {cancelStep === "saving" ? text.saving : text.job.cancel}
          </button>
        </>
      )}
      {returnProps !== undefined && !isOpen && (
        <ReturnJob job={job} isSaving={isSaving} {...returnProps} />
      )}
      {frontDesk?.returnJob === "too_late" && !isOpen && (
        <p role="alert">{text.job.tooLateToReturn}</p>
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

      {cancelStep === "asking" && frontDesk !== undefined && (
        <Question
          question={text.job.cancelQuestion(formatPlateInText(job.plate))}
          yes={text.job.yesCancel}
          no={text.job.noCancel}
          onYes={() => void cancel(frontDesk.onCancel)}
          onNo={() => {
            setCancelStep("ready");
          }}
        />
      )}
    </>
  );
}

function describe(event: JobEvent): string {
  if (event.change === "plate_corrected") {
    return text.job.plateCorrected(
      formatPlateInText(event.oldPlate),
      formatPlateInText(event.newPlate),
    );
  }
  const { change, mechanicName } = event;
  if (change === "added") return text.job.added;
  if (change === "name_corrected") return text.job.nameCorrected;
  if (change === "corrected") return text.job.corrected;
  if (change === "returned") return text.job.returned;
  if (change === "ready_undone") return text.job.readyUndone;
  if (change === "named_mechanic_changed") {
    return `${text.job.namedMechanic}: ${mechanicName ?? text.jobForm.anyMechanic}`;
  }
  if (change === "repair_mechanic_changed") {
    return `${text.job.repairMechanic}: ${mechanicName ?? text.job.nobodyYet}`;
  }
  return text.status[change];
}
