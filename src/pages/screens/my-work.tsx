import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { isOpenState, type StatusChange } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import { jobsToTake } from "../../shared/queue-rules.ts";
import type { StaffName } from "../../shared/staff.ts";
import { permittedChanges } from "../../shared/status-rules.ts";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import type { Job, JobsToAskAbout } from "./job.ts";
import { Question, StatusWord } from "./parts.tsx";
import { StatusButtons } from "./status-buttons.tsx";

type WorkJob = Pick<
  Job,
  "id" | "plate" | "problem" | "status" | "namedMechanic" | "repairMechanic"
>;

interface MyWorkProps {
  readonly mechanic: StaffName;
  /** The open jobs, and the closed jobs that the page knows. */
  readonly jobs: readonly WorkJob[];
  /** The job that the mechanic just took. */
  readonly takenJobId: number | undefined;
  /** The page saves a change. */
  readonly isSaving?: boolean;
  readonly onTakeNext: (acceptsOneMore: boolean) => JobsToAskAbout | Promise<JobsToAskAbout>;
  readonly onChangeStatus: (
    jobId: number,
    change: StatusChange,
    acceptsOneMore: boolean,
  ) => JobsToAskAbout | Promise<JobsToAskAbout>;
}

type TakeState =
  | { readonly step: "ready" | "taking" }
  | { readonly step: "asking"; readonly jobsInRepair: JobsToAskAbout };

export function MyWork(props: MyWorkProps): JSX.Element {
  const { mechanic, jobs, takenJobId, isSaving = false, onTakeNext, onChangeStatus } = props;
  const [state, setState] = useState<TakeState>({ step: "ready" });
  const cards = useCards(mechanic.id, jobs);
  const jobsForMe = jobsToTake(mechanic.id, jobs).length;
  const waitingJobs = jobs.filter((job) => job.status === "waiting").length;

  async function takeNext(acceptsOneMore: boolean): Promise<void> {
    setState({ step: "taking" });
    const jobsInRepair = await onTakeNext(acceptsOneMore);
    ignoreTaps();
    setState(jobsInRepair.length === 0 ? { step: "ready" } : { step: "asking", jobsInRepair });
  }

  return (
    <>
      <h1>{text.myWork.title}</h1>
      <div class="take-next">
        {jobsForMe > 0 ? (
          <>
            <button
              type="button"
              class="main-action"
              disabled={isSaving || state.step === "taking"}
              onClick={() => void takeNext(false)}
            >
              {state.step === "taking" ? text.saving : text.myWork.takeNext}
            </button>
            <p>{text.myWork.waitingForYou(jobsForMe)}</p>
          </>
        ) : (
          <p>
            {text.myWork.nothingWaits}
            {/* No job waits for this mechanic, so all of them are for others. */}
            {waitingJobs > 0 && ` ${text.myWork.waitingForOthers(waitingJobs)}`}
          </p>
        )}
      </div>

      {cards.length === 0 && <p>{text.myWork.noJobs}</p>}
      {cards.map((job) => (
        <article
          key={job.id}
          ref={job.id === takenJobId ? showWholeCard : null}
          class={`card ${job.status}`}
          aria-label={formatPlate(job.plate)}
        >
          <h2 class="plate">{formatPlate(job.plate)}</h2>
          <StatusWord status={job.status} />
          <span>{job.problem}</span>
          <StatusButtons
            plate={job.plate}
            // A job that is not in the list any more is closed, and possibly its new state is unknown.
            changes={
              jobs.some(({ id }) => id === job.id)
                ? permittedChanges(job, { id: mechanic.id, isFrontDesk: false })
                : []
            }
            isDisabled={isSaving || state.step === "taking"}
            onChange={(change, acceptsOneMore) => onChangeStatus(job.id, change, acceptsOneMore)}
          />
        </article>
      ))}

      {state.step === "asking" && (
        <Question
          question={text.myWork.takeOneMore(
            state.jobsInRepair.map(({ plate }) => formatPlate(plate)),
          )}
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

type TakenMessageProps = Pick<MyWorkProps, "mechanic" | "jobs" | "takenJobId">;

/** Shows the plate of the job that the mechanic just took. */
export function TakenMessage(props: TakenMessageProps): JSX.Element | null {
  const { mechanic, jobs, takenJobId } = props;
  const job = jobs.find(({ id }) => id === takenJobId);
  if (job?.status !== "in_repair" || job.repairMechanic?.id !== mechanic.id) return null;
  return (
    <p class="message good" role="status">
      {text.myWork.taken(formatPlate(job.plate))}
    </p>
  );
}

/** A new card comes at the end, and that is possibly below the end of the screen. */
function showWholeCard(card: HTMLElement | null): void {
  if (card === null) return;
  card.scrollIntoView({ block: "nearest" });
  // After a lost answer, the page moves without a tap.
  ignoreTaps();
}

/** In the order of the cards when the page opens. The job that the mechanic does now is first. */
const cardStates = ["in_repair", "waiting_for_parts", "ready"] as const;

/**
 * The jobs of the cards. While the page is open, each card keeps its place, because a card that moves
 * can put a different motorcycle below the finger. New jobs come at the end.
 */
function useCards(mechanicId: number, jobs: readonly WorkJob[]): readonly WorkJob[] {
  const [shown, setShown] = useState(() => ({
    jobs,
    cards: cardStates.flatMap((state) =>
      jobs.filter(
        ({ status, repairMechanic }) => status === state && repairMechanic?.id === mechanicId,
      ),
    ),
  }));
  if (shown.jobs === jobs) return shown.cards;

  const newJobs = jobs.filter(
    (job) =>
      job.repairMechanic?.id === mechanicId &&
      isOpenState(job.status) &&
      !shown.cards.some(({ id }) => id === job.id),
  );
  const cards = [
    ...shown.cards.map((card) => jobs.find(({ id }) => id === card.id) ?? card),
    ...newJobs,
  ];
  setShown({ jobs, cards });
  return cards;
}
