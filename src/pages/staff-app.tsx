import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { QueueJob } from "../shared/job.ts";
import { formatPlate } from "../shared/plate.ts";
import { canAddJobs, canTakeJobs, type StaffMember } from "../shared/staff.ts";
import { saveNewJob, takeNextJob } from "./api.ts";
import { ignoreTaps } from "./ignore-taps.ts";
import { AddJob } from "./screens/job-form.tsx";
import { MyWork } from "./screens/my-work.tsx";
import { Navigation } from "./screens/navigation.tsx";
import { BackButton } from "./screens/parts.tsx";
import { Queue } from "./screens/queue.tsx";
import { formatTime } from "./screens/shop-time.ts";
import { text } from "./text.ts";
import { useHash } from "./use-hash.ts";
import { useQueue, type LiveQueue } from "./use-queue.ts";
import { useSampleStaff } from "./use-sample-staff.ts";

const queueAddress = "#/";
const addAddress = "#/add";
const myWorkAddress = "#/my-work";
const mechanicScreens = { "my-work": myWorkAddress, queue: queueAddress } as const;
const savedMessageMs = 10_000;

/** The app of the staff. It saves its changes on the server. */
export function StaffApp(): JSX.Element {
  const hash = useHash();
  const queue = useQueue();
  const { staff, person, select } = useSampleStaff();
  const [savedPlate, setSavedPlate] = useState<string>();
  /** The screen that waits for the answer to a change. */
  const [savingAddress, setSavingAddress] = useState<string>();
  const isSaving = savingAddress !== undefined;
  const address = savingAddress ?? hash;
  const canAdd = person !== undefined && canAddJobs(person);
  const canTake = person !== undefined && canTakeJobs(person);
  const isMyWork = canTake && address === myWorkAddress;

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

  return (
    <div class="page">
      <StaffChoice staff={staff} person={person} isDisabled={isSaving} onSelect={select} />
      <main>
        {isMyWork ? (
          <MyWorkScreen
            key={person.id}
            person={person}
            queue={queue}
            onSaving={(isWaiting) => {
              setSavingAddress(isWaiting ? myWorkAddress : undefined);
            }}
          />
        ) : canAdd && address === addAddress ? (
          <AddScreen
            staffId={person.id}
            isSaving={isSaving}
            onSaving={(isWaiting) => {
              setSavingAddress(isWaiting ? addAddress : undefined);
            }}
            onSaved={(job) => {
              queue.showSavedJob(job);
              setSavedPlate(formatPlate(job.plate));
              // "Back" must not open the form again.
              window.location.replace(queueAddress);
              ignoreTaps();
            }}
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
        {queue.isConnectionLost && (
          <p class="connection-lost" role="alert">
            {queue.data === undefined
              ? text.connectionLostBeforeData
              : text.connectionLost(formatTime(queue.data.updateTime))}
          </p>
        )}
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
  return <Queue jobs={queue.data.jobs} addAddress={canAdd ? addAddress : undefined} />;
}

interface LoadingProps {
  readonly title: string;
  readonly queue: LiveQueue;
}

function Loading({ title, queue }: LoadingProps): JSX.Element {
  return (
    <>
      <h1>{title}</h1>
      {!queue.isConnectionLost && <p>{text.queue.loading}</p>}
    </>
  );
}

interface MyWorkScreenProps {
  readonly person: StaffMember;
  readonly queue: LiveQueue;
  readonly onSaving: (isSaving: boolean) => void;
}

function MyWorkScreen({ person, queue, onSaving }: MyWorkScreenProps): JSX.Element {
  // The server does a request with the same number one time only. If an answer is lost, the next try
  // must not take a second job.
  const requestNumberRef = useRef<string | undefined>(undefined);

  if (queue.data === undefined) return <Loading title={text.myWork.title} queue={queue} />;
  return (
    <MyWork
      mechanic={person}
      jobs={queue.data.jobs}
      onTakeNext={async ({ acceptsOneMore, isSameTry }) => {
        const requestNumber =
          (isSameTry ? requestNumberRef.current : undefined) ?? crypto.randomUUID();
        requestNumberRef.current = requestNumber;
        onSaving(true);
        const result = await takeNextJob({ requestNumber, acceptsOneMore }, person.id);
        onSaving(false);
        if (result.outcome === "taken") queue.showSavedJob(result.job);
        if (result.outcome === "no_job_waits") queue.showJobs(result.jobs);
        return result;
      }}
    />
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
