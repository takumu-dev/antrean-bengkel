import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { QueueJob } from "../shared/job.ts";
import { formatPlate } from "../shared/plate.ts";
import { canTakeJobs, isFrontDesk, type StaffMember } from "../shared/staff.ts";
import { permittedChanges } from "../shared/status-rules.ts";
import { saveNewJob } from "./api.ts";
import { ignoreTaps } from "./ignore-taps.ts";
import { JobDetail } from "./screens/job-detail.tsx";
import { AddJob } from "./screens/job-form.tsx";
import { MyWork } from "./screens/my-work.tsx";
import { Navigation } from "./screens/navigation.tsx";
import { BackButton } from "./screens/parts.tsx";
import { Queue } from "./screens/queue.tsx";
import { formatTime } from "./screens/shop-time.ts";
import { text } from "./text.ts";
import { useChangeStatus, type ChangeOfStatus } from "./use-change-status.ts";
import { useClosedJobs } from "./use-closed-jobs.ts";
import { useHash } from "./use-hash.ts";
import { useJob } from "./use-job.ts";
import { useQueue, type LiveQueue } from "./use-queue.ts";
import { useSampleStaff } from "./use-sample-staff.ts";
import { useTakeNext, type TakeNext } from "./use-take-next.ts";

const queueAddress = "#/";
const addAddress = "#/add";
const myWorkAddress = "#/my-work";
const jobAddressStart = "#/job/";
const mechanicScreens = { "my-work": myWorkAddress, queue: queueAddress } as const;
const savedMessageMs = 10_000;

function jobAddress(jobId: number): string {
  return jobAddressStart + jobId.toString();
}

/** Returns `undefined` if this is not the address of a job. */
function readJobId(address: string): number | undefined {
  if (!address.startsWith(jobAddressStart)) return undefined;
  const id = Number(address.slice(jobAddressStart.length));
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** The app of the staff. It saves its changes on the server. */
export function StaffApp(): JSX.Element {
  const hash = useHash();
  const queue = useQueue();
  const take = useTakeNext(queue);
  const change = useChangeStatus(queue);
  const { staff, person, select } = useSampleStaff();
  const [savedPlate, setSavedPlate] = useState<string>();
  /** The screen that waits for the answer to a change. */
  const [savingAddress, setSavingAddress] = useState<string>();
  const isSaving = savingAddress !== undefined;
  const address = savingAddress ?? hash;
  const canAdd = person !== undefined && isFrontDesk(person);
  const canTake = person !== undefined && canTakeJobs(person);
  const isMyWork = canTake && address === myWorkAddress;
  const jobId = readJobId(address);
  const messages = [
    person !== undefined && !isSaving ? change.messageFor(person) : undefined,
    isMyWork && !isSaving && take.hasFailed(person) ? text.myWork.notSaved : undefined,
  ].filter((message) => message !== undefined);

  useEffect(() => {
    if (savedPlate === undefined) return undefined;
    const timer = window.setTimeout(() => {
      setSavedPlate(undefined);
    }, savedMessageMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [savedPlate]);

  // The "back" button of the phone must not hide the answer: the change is possibly not saved.
  useEffect(() => {
    if (savingAddress !== undefined && hash !== savingAddress) window.location.hash = savingAddress;
  }, [savingAddress, hash]);

  function saveOn(screenAddress: string): (isWaiting: boolean) => void {
    return (isWaiting) => {
      setSavingAddress(isWaiting ? screenAddress : undefined);
    };
  }

  return (
    <div class={isMyWork ? "page fixed-cards" : "page"}>
      <StaffChoice staff={staff} person={person} isDisabled={isSaving} onSelect={select} />
      <main>
        {isMyWork ? (
          <MyWorkScreen
            key={person.id}
            person={person}
            queue={queue}
            take={take}
            change={change}
            isSaving={isSaving}
            onSaving={saveOn(myWorkAddress)}
          />
        ) : canAdd && address === addAddress ? (
          <AddScreen
            staffId={person.id}
            isSaving={isSaving}
            onSaving={saveOn(addAddress)}
            onSaved={(job) => {
              queue.showSavedJob(job);
              setSavedPlate(formatPlate(job.plate));
              // "Back" must not open the form again.
              window.location.replace(queueAddress);
              ignoreTaps();
            }}
          />
        ) : person !== undefined && jobId !== undefined ? (
          <JobScreen
            key={jobId}
            jobId={jobId}
            person={person}
            queue={queue}
            change={change}
            isSaving={isSaving}
            onSaving={saveOn(jobAddress(jobId))}
          />
        ) : (
          <>
            {savedPlate !== undefined && (
              <p class="saved" role="status">
                {text.queue.saved(savedPlate)}
              </p>
            )}
            <QueueScreen queue={queue} canAdd={canAdd} />
            <a class="button second" href="/contoh/">
              {text.seeSampleScreens}
            </a>
          </>
        )}
      </main>
      <div class="page-end">
        <div class="messages">
          {messages.map((message) => (
            <p key={message} class="message" role="alert">
              {message}
            </p>
          ))}
          {queue.isConnectionLost && (
            <p class="message" role="alert">
              {queue.data === undefined
                ? text.connectionLostBeforeData
                : text.connectionLost(formatTime(queue.data.updateTime))}
            </p>
          )}
        </div>
        {canTake && (
          <Navigation
            screens={["my-work", "queue"]}
            current={isMyWork ? "my-work" : "queue"}
            addressOf={(screen) => mechanicScreens[screen]}
          />
        )}
      </div>
    </div>
  );
}

interface StaffChoiceProps {
  readonly staff: readonly StaffMember[];
  readonly person: StaffMember | undefined;
  readonly isDisabled: boolean;
  readonly onSelect: (staffId: number) => void;
}

function StaffChoice({ staff, person, isDisabled, onSelect }: StaffChoiceProps): JSX.Element {
  return (
    <div class="sample-note">
      <label for="staff-choice">{text.tryAs}</label>
      <select
        id="staff-choice"
        disabled={isDisabled}
        onChange={(event) => {
          onSelect(Number(event.currentTarget.value));
        }}
      >
        {staff.map(({ id, name, roles }) => (
          <option key={id} value={id} selected={id === person?.id}>
            {`${name} · ${roles.map((role) => text.roles[role]).join(", ")}`}
          </option>
        ))}
      </select>
    </div>
  );
}

interface QueueScreenProps {
  readonly queue: LiveQueue;
  readonly canAdd: boolean;
}

function QueueScreen({ queue, canAdd }: QueueScreenProps): JSX.Element {
  if (queue.data === undefined) return <Loading title={text.queue.title} queue={queue} />;
  return (
    <Queue
      jobs={queue.data.jobs}
      addAddress={canAdd ? addAddress : undefined}
      jobAddress={jobAddress}
    />
  );
}

interface LoadingProps {
  readonly title: string;
  readonly queue: LiveQueue;
  readonly note?: string;
}

function Loading({ title, queue, note = text.queue.loading }: LoadingProps): JSX.Element {
  return (
    <>
      <h1>{title}</h1>
      {!queue.isConnectionLost && <p>{note}</p>}
    </>
  );
}

interface MyWorkScreenProps {
  readonly person: StaffMember;
  readonly queue: LiveQueue;
  readonly take: TakeNext;
  readonly change: ChangeOfStatus;
  readonly isSaving: boolean;
  readonly onSaving: (isSaving: boolean) => void;
}

function MyWorkScreen(props: MyWorkScreenProps): JSX.Element {
  const { person, queue, take, change, isSaving, onSaving } = props;
  useClosedJobs(person.id, queue);
  if (queue.data === undefined) return <Loading title={text.myWork.title} queue={queue} />;
  const { jobs } = queue.data;
  return (
    <MyWork
      mechanic={person}
      jobs={jobs}
      isSaving={isSaving}
      onTakeNext={async (acceptsOneMore) => {
        onSaving(true);
        const jobInRepair = await take.takeNext(person, acceptsOneMore);
        onSaving(false);
        return jobInRepair;
      }}
      onChangeStatus={async (jobId, newChange, acceptsOneMore) => {
        const job = jobs.find(({ id }) => id === jobId);
        if (job === undefined) return undefined;
        onSaving(true);
        const result = await change.changeStatus(person, job, newChange, acceptsOneMore);
        onSaving(false);
        return result.outcome === "has_job_in_repair" ? result.job : undefined;
      }}
    />
  );
}

interface JobScreenProps {
  readonly jobId: number;
  readonly person: StaffMember;
  readonly queue: LiveQueue;
  readonly change: ChangeOfStatus;
  readonly isSaving: boolean;
  readonly onSaving: (isSaving: boolean) => void;
}

function JobScreen(props: JobScreenProps): JSX.Element {
  const { jobId, person, queue, change, isSaving, onSaving } = props;
  const { job, show } = useJob(jobId, queue);
  // The answer can be slow. The second of two fast taps on a card must not press "back".
  useEffect(() => {
    ignoreTaps();
  }, []);
  if (job === "unknown") return <QueueScreen queue={queue} canAdd={isFrontDesk(person)} />;
  return (
    <>
      <BackButton firstAddress={queueAddress} isDisabled={isSaving} />
      {job === undefined ? (
        <Loading title={text.job.title} queue={queue} note={text.job.loading} />
      ) : (
        <JobDetail
          job={{
            ...job,
            history: job.history.map((event) => ({ ...event, time: new Date(event.time) })),
          }}
          jobs={queue.data?.jobs}
          changes={permittedChanges(job, { id: person.id, isFrontDesk: isFrontDesk(person) })}
          isSaving={isSaving}
          onChangeStatus={async (newChange, acceptsOneMore) => {
            onSaving(true);
            const result = await change.changeStatus(person, job, newChange, acceptsOneMore);
            onSaving(false);
            if (result.outcome === "changed" || result.outcome === "job_changed") show(result.job);
            return result.outcome === "has_job_in_repair" ? result.job : undefined;
          }}
        />
      )}
    </>
  );
}

interface AddScreenProps {
  readonly staffId: number;
  readonly isSaving: boolean;
  readonly onSaving: (isSaving: boolean) => void;
  readonly onSaved: (job: QueueJob) => void;
}

function AddScreen({ staffId, isSaving, onSaving, onSaved }: AddScreenProps): JSX.Element {
  // The server saves a request with the same number one time only. If an answer is lost and the person
  // tries again with the same text, the number stays the same. A different text gets a new number, and
  // the server also gets the numbers before it. Then it can ask if an earlier try is already saved.
  const requestNumbersRef = useRef(new Map<string, string>());

  return (
    <>
      <BackButton firstAddress={queueAddress} isDisabled={isSaving} />
      <AddJob
        onAdd={async ({ plate, customerName, problem }, acceptsSecondJob) => {
          const content = JSON.stringify([plate, customerName, problem]);
          const requestNumber = requestNumbersRef.current.get(content) ?? crypto.randomUUID();
          requestNumbersRef.current.set(content, requestNumber);
          const earlierRequestNumbers = [...requestNumbersRef.current.values()].filter(
            (number) => number !== requestNumber,
          );
          onSaving(true);
          const result = await saveNewJob(
            {
              plate,
              customerName,
              problem,
              requestNumber,
              earlierRequestNumbers,
              acceptsSecondJob,
            },
            staffId,
          );
          onSaving(false);
          if (result.outcome === "saved") onSaved(result.job);
          return result;
        }}
      />
    </>
  );
}
