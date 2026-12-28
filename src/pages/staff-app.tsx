import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { QueueJob } from "../shared/job.ts";
import { formatPlate } from "../shared/plate.ts";
import { canAddJobs, type StaffMember } from "../shared/staff.ts";
import { saveNewJob } from "./api.ts";
import { AddJob } from "./screens/job-form.tsx";
import { BackButton } from "./screens/parts.tsx";
import { Queue } from "./screens/queue.tsx";
import { formatTime } from "./screens/shop-time.ts";
import { text } from "./text.ts";
import { useHash } from "./use-hash.ts";
import { useQueue, type LiveQueue } from "./use-queue.ts";
import { useSampleStaff } from "./use-sample-staff.ts";

const queueAddress = "#/";
const addAddress = "#/add";
const savedMessageMs = 10_000;

/** The app of the staff. It saves its changes on the server. */
export function StaffApp(): JSX.Element {
  const hash = useHash();
  const queue = useQueue();
  const { staff, person, select } = useSampleStaff();
  const [savedPlate, setSavedPlate] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);
  const canAdd = person !== undefined && canAddJobs(person);

  useEffect(() => {
    if (savedPlate === undefined) return undefined;
    const timer = window.setTimeout(() => {
      setSavedPlate(undefined);
    }, savedMessageMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [savedPlate]);

  // The "back" button of the phone must not hide the answer: the job is possibly not saved.
  useEffect(() => {
    if (isSaving && hash !== addAddress) window.location.hash = addAddress;
  }, [isSaving, hash]);

  return (
    <div class="page">
      <StaffChoice staff={staff} person={person} isDisabled={isSaving} onSelect={select} />
      <main>
        {canAdd && (hash === addAddress || isSaving) ? (
          <AddScreen
            staffId={person.id}
            isSaving={isSaving}
            onSaving={setIsSaving}
            onSaved={(job) => {
              queue.showSavedJob(job);
              setSavedPlate(formatPlate(job.plate));
              // "Back" must not open the form again.
              window.location.replace(queueAddress);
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
      {queue.isConnectionLost && (
        <p class="connection-lost" role="alert">
          {queue.data === undefined
            ? text.connectionLostBeforeData
            : text.connectionLost(formatTime(queue.data.updateTime))}
        </p>
      )}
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
  if (queue.data === undefined) {
    return (
      <>
        <h1>{text.queue.title}</h1>
        {!queue.isConnectionLost && <p>{text.queue.loading}</p>}
      </>
    );
  }
  return (
    <Queue
      // The mechanics of a job come with "take next".
      jobs={queue.data.jobs.map((job) => ({ ...job, namedMechanic: null, repairMechanic: null }))}
      addAddress={canAdd ? addAddress : undefined}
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
