import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { isOpenState, type JobWithHistory, type QueueJob, type StaffJob } from "../shared/job.ts";
import { formatPlate } from "../shared/plate.ts";
import { canTakeJobs, isFrontDesk, isOwner, type StaffMember } from "../shared/staff.ts";
import { permittedChanges } from "../shared/status-rules.ts";
import {
  saveNewJob,
  setUpOwner,
  signIn,
  signOut,
  type FrontDeskChangeResult,
  type SignInResult,
} from "./api.ts";
import { ignoreTaps } from "./ignore-taps.ts";
import { ManageStaff, isStaffAddress, staffAddress } from "./manage-staff.tsx";
import { JobDetail } from "./screens/job-detail.tsx";
import { AddJob, CorrectJob } from "./screens/job-form.tsx";
import { MyWork, TakenMessage } from "./screens/my-work.tsx";
import { Navigation } from "./screens/navigation.tsx";
import { BackButton, rolesOf } from "./screens/parts.tsx";
import { Queue } from "./screens/queue.tsx";
import { Setup } from "./screens/setup.tsx";
import { formatEndOfWait, formatTime } from "./screens/shop-time.ts";
import { SignIn } from "./screens/sign-in.tsx";
import { text } from "./text.ts";
import { useChangeJob, type ChangeOfJob, type CorrectionData } from "./use-change-job.ts";
import { useClosedJobs } from "./use-closed-jobs.ts";
import { leaveForm, useHash, useLastAddress } from "./use-hash.ts";
import { useJob } from "./use-job.ts";
import { useQueue, type LiveQueue } from "./use-queue.ts";
import { useSession } from "./use-session.ts";
import { useShortTime } from "./use-short-time.ts";
import { useTakeNext, type TakeNext } from "./use-take-next.ts";

const queueAddress = "#/";
const addAddress = "#/add";
const myWorkAddress = "#/my-work";
const jobAddressStart = "#/job/";
/** The operator gives this address, together with a setup code. No page has a link to it. */
const setupAddress = "#/setup";
const mainScreens = { "my-work": myWorkAddress, queue: queueAddress, staff: staffAddress } as const;
const lastNameKey = "lastName";

function jobAddress(jobId: number): string {
  return jobAddressStart + jobId.toString();
}

function correctAddress(jobId: number): string {
  return `${jobAddress(jobId)}/correct`;
}

/** Returns `undefined` if this is not the address of a job, or of the form that corrects it. */
function readJobId(address: string): number | undefined {
  if (!address.startsWith(jobAddressStart)) return undefined;
  const id = Number(address.slice(jobAddressStart.length).replace(/\/correct$/, ""));
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** The app of the staff. It shows data only to a person who is signed in. */
export function StaffApp(): JSX.Element {
  const hash = useHash();
  const { person, isConnectionLost, setPerson } = useSession();

  /** Returns the message for the person, or goes to the first screen of the person. */
  function finish(result: SignInResult, noAnswer: string): string | undefined {
    switch (result.outcome) {
      case "signed_in":
        localStorage.setItem(lastNameKey, result.person.name);
        // Also for a person who was signed in before and used a setup code.
        ignoreTaps();
        window.location.replace(canTakeJobs(result.person) ? myWorkAddress : queueAddress);
        setPerson(result.person);
        return undefined;
      case "wrong_name_or_pin":
        return text.signIn.wrongNameOrPin;
      case "locked":
        return text.signIn.locked(formatEndOfWait(result.lockEnd));
      case "address_locked":
        return text.signIn.addressLocked(formatEndOfWait(result.lockEnd));
      case "wrong_code":
        return text.setup.wrongCode;
      case "name_taken":
        return text.staff.nameTaken;
      case "no_answer":
        return noAnswer;
    }
  }

  if (hash === setupAddress) {
    return (
      <EntryPage>
        <Setup
          signInAddress={queueAddress}
          onSetUp={async (input) => finish(await setUpOwner(input), text.setup.noAnswer)}
        />
      </EntryPage>
    );
  }
  if (person === undefined) {
    return (
      <EntryPage>
        <h1>{text.queue.title}</h1>
        {isConnectionLost ? (
          <p class="message" role="alert">
            {text.connectionLostBeforeData}
          </p>
        ) : (
          <p>{text.queue.loading}</p>
        )}
      </EntryPage>
    );
  }
  if (person === "signed_out") {
    return (
      <EntryPage>
        <SignIn
          lastName={localStorage.getItem(lastNameKey) ?? ""}
          onSignIn={async (name, pin) => finish(await signIn({ name, pin }), text.signIn.noAnswer)}
        />
      </EntryPage>
    );
  }
  return (
    <SignedInApp
      // A different person starts with new screens, and gets no message about the changes of another.
      key={person.id}
      person={person}
      onSignedOut={() => {
        setPerson("signed_out");
      }}
    />
  );
}

function EntryPage({ children }: { readonly children: ComponentChildren }): JSX.Element {
  return (
    <div class="page">
      <main>{children}</main>
    </div>
  );
}

interface SignedInAppProps {
  readonly person: StaffMember;
  readonly onSignedOut: () => void;
}

/** It saves its changes on the server. */
function SignedInApp({ person, onSignedOut }: SignedInAppProps): JSX.Element {
  const hash = useHash();
  const queue = useQueue();
  const change = useChangeJob(person, queue);
  const [savedPlate, setSavedPlate] = useShortTime<string>();
  /** The screen that waits for the answer to a change. */
  const [savingAddress, setSavingAddress] = useState<string>();
  const [signOutState, setSignOutState] = useState<"none" | "waiting" | "failed">("none");
  const isSaving = savingAddress !== undefined;
  const address = savingAddress ?? hash;
  const lastAddress = useLastAddress(address);
  const canAdd = isFrontDesk(person);
  const canTake = canTakeJobs(person);
  const isMyWork = canTake && address === myWorkAddress;
  const canManageStaff = isOwner(person);
  const isStaff = canManageStaff && isStaffAddress(address);
  const screens = [
    ...(canTake ? (["my-work"] as const) : []),
    "queue" as const,
    ...(canManageStaff ? (["staff"] as const) : []),
  ];
  const take = useTakeNext(person, queue, isMyWork);
  const jobId = readJobId(address);
  const messages = [
    isSaving ? undefined : change.message,
    isMyWork && !isSaving && take.hasFailed ? text.notSaved : undefined,
    signOutState === "failed" ? text.signIn.notSignedOut : undefined,
  ].filter((message) => message !== undefined);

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
      <div class="top-row">
        <span>{`${person.name} · ${rolesOf(person)}`}</span>
        <button
          type="button"
          disabled={isSaving || signOutState === "waiting"}
          onClick={() => {
            setSignOutState("waiting");
            void signOut(person.id).then((outcome) => {
              setSignOutState(outcome === "no_answer" ? "failed" : "none");
              if (outcome === "signed_out") onSignedOut();
            });
          }}
        >
          {text.signIn.signOut}
        </button>
      </div>
      <main>
        {isMyWork ? (
          <MyWorkScreen
            person={person}
            queue={queue}
            take={take}
            change={change}
            isSaving={isSaving}
            onSaving={saveOn(myWorkAddress)}
          />
        ) : isStaff ? (
          <ManageStaff
            owner={person}
            address={address}
            queue={queue}
            change={change}
            jobAddress={jobAddress}
            isSaving={isSaving}
            onSaving={saveOn(address)}
          />
        ) : canAdd && address === addAddress ? (
          <AddScreen
            staffId={person.id}
            queue={queue}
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
        ) : canAdd && jobId !== undefined && address === correctAddress(jobId) ? (
          <CorrectScreen
            key={address}
            lastAddress={lastAddress}
            jobId={jobId}
            queue={queue}
            change={change}
            isSaving={isSaving}
            onSaving={saveOn(address)}
          />
        ) : jobId !== undefined ? (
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
          {isMyWork && (
            <TakenMessage
              mechanic={person}
              jobs={queue.data?.jobs ?? []}
              takenJobId={take.takenJobId}
            />
          )}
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
        {screens.length > 1 && (
          <Navigation
            screens={screens}
            current={isMyWork ? "my-work" : isStaff ? "staff" : "queue"}
            addressOf={(screen) => mainScreens[screen]}
          />
        )}
      </div>
    </div>
  );
}

interface QueueScreenProps {
  readonly queue: LiveQueue;
  /** Only the front desk can add and return a job. */
  readonly canAdd: boolean;
}

function QueueScreen({ queue, canAdd }: QueueScreenProps): JSX.Element {
  if (queue.data === undefined) return <Loading title={text.queue.title} queue={queue} />;
  return (
    <Queue
      jobs={queue.data.jobs}
      jobIdsToMove={queue.data.jobIdsToMove}
      returnableJobs={canAdd ? queue.data.returnableJobs : []}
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
  readonly change: ChangeOfJob;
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
      takenJobId={take.takenJobId}
      isSaving={isSaving}
      onTakeNext={async (acceptsOneMore) => {
        onSaving(true);
        const jobsInRepair = await take.takeNext(acceptsOneMore);
        onSaving(false);
        return jobsInRepair;
      }}
      onChangeStatus={async (jobId, newChange, acceptsOneMore) => {
        const job = jobs.find(({ id }) => id === jobId);
        if (job === undefined) return [];
        onSaving(true);
        const result = await change.changeStatus(job, newChange, acceptsOneMore);
        onSaving(false);
        return result.outcome === "has_job_in_repair" ? result.jobs : [];
      }}
    />
  );
}

interface JobScreenProps {
  readonly jobId: number;
  readonly person: StaffMember;
  readonly queue: LiveQueue;
  readonly change: ChangeOfJob;
  readonly isSaving: boolean;
  readonly onSaving: (isSaving: boolean) => void;
}

function JobScreen(props: JobScreenProps): JSX.Element {
  const { jobId, person, queue, change, isSaving, onSaving } = props;
  const { job, show } = useJob(jobId, queue);
  // The person had the button, so the page says why it goes away. A final job stays final.
  const [returnState, setReturnState] = useState<"none" | "possible" | "too_late">("none");
  // The answer can be slow. The second of two fast taps on a card must not press "back".
  useEffect(() => {
    ignoreTaps();
  }, []);
  if (job === "unknown") return <QueueScreen queue={queue} canAdd={isFrontDesk(person)} />;
  const isListed = queue.data?.returnableJobs.some(({ id }) => id === jobId) === true;
  const newReturnState = nextReturnState();
  if (newReturnState !== returnState) setReturnState(newReturnState);
  const canMove =
    isFrontDesk(person) &&
    (job?.status === "waiting" || queue.data?.jobIdsToMove.includes(jobId) === true);

  function nextReturnState(): typeof returnState {
    if (job === undefined || job === "unknown" || isOpenState(job.status)) return "none";
    if (returnState === "too_late") return "too_late";
    if (isListed) return "possible";
    // If another person opened the job again, the new data of the job come after the list.
    const isOpenAgain = queue.data?.jobs.some(({ id }) => id === jobId) === true;
    return returnState === "possible" && !isOpenAgain ? "too_late" : returnState;
  }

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
            const result = await change.changeStatus(job, newChange, acceptsOneMore);
            onSaving(false);
            if (result.outcome === "changed" || result.outcome === "job_changed") show(result.job);
            return result.outcome === "has_job_in_repair" ? result.jobs : [];
          }}
          move={
            canMove && queue.data !== undefined
              ? {
                  mechanics: queue.data.mechanics,
                  onMove: async (mechanicId) => {
                    onSaving(true);
                    const result = await change.changeMechanic(job, mechanicId);
                    onSaving(false);
                    if ("job" in result) show(result.job);
                    return result.outcome !== "mechanic_unavailable";
                  },
                }
              : undefined
          }
          frontDesk={
            isFrontDesk(person)
              ? {
                  correctAddress: correctAddress(jobId),
                  onCancel: async () => {
                    onSaving(true);
                    const result = await change.cancel(job);
                    onSaving(false);
                    if ("job" in result && "history" in result.job) show(result.job);
                  },
                  returnJob:
                    returnState === "too_late"
                      ? "too_late"
                      : isListed
                        ? {
                            mechanics: queue.data.mechanics,
                            onReturn: async (acceptsSecondJob, mechanicId) => {
                              onSaving(true);
                              const result = await change.returnToQueue(
                                job,
                                acceptsSecondJob,
                                mechanicId,
                              );
                              onSaving(false);
                              if (
                                result.outcome === "plate_has_open_job" ||
                                result.outcome === "mechanic_unavailable"
                              ) {
                                return result;
                              }
                              if (result.outcome === "too_late") setReturnState("too_late");
                              if ("job" in result) show(result.job);
                              return { outcome: "finished" };
                            },
                          }
                        : undefined,
                }
              : undefined
          }
        />
      )}
    </>
  );
}

interface CorrectScreenProps {
  /** The address of the screen before this one. */
  readonly lastAddress: string | undefined;
  readonly jobId: number;
  readonly queue: LiveQueue;
  readonly change: ChangeOfJob;
  readonly isSaving: boolean;
  readonly onSaving: (isSaving: boolean) => void;
}

function CorrectScreen(props: CorrectScreenProps): JSX.Element {
  const { lastAddress, jobId, queue, change, isSaving, onSaving } = props;
  const { job: newestJob } = useJob(jobId, queue);
  /** What this form sent without an answer. The server possibly saved one of them. */
  const [failedTries, setFailedTries] = useState<readonly CorrectionData[]>([]);
  /** A saved try of this form, if the person continued after a lost answer. */
  const [savedJob, setSavedJob] = useState<JobWithHistory>();
  const hasLeftRef = useRef(false);
  // The form keeps the version that the person saw first. If another person changes the job now, the
  // server refuses the form, because it would undo that change.
  const [job, setJob] = useState<JobWithHistory>();
  if (job === undefined && newestJob !== undefined && newestJob !== "unknown") setJob(newestJob);
  const isClosed = job !== undefined && !isOpenState(job.status);

  useEffect(() => {
    if (isClosed) leave();
  });

  function leave(): void {
    // The address changes later than this call.
    if (hasLeftRef.current) return;
    hasLeftRef.current = true;
    leaveForm(jobAddress(jobId), lastAddress);
    ignoreTaps();
  }

  async function correct(
    base: JobWithHistory,
    data: CorrectionData,
  ): Promise<FrontDeskChangeResult> {
    const result = await change.correct(base, data);
    if (result.outcome === "not_saved") setFailedTries((old) => [...old, data]);
    if (
      result.outcome === "job_changed" &&
      result.job.version === base.version + 1 &&
      failedTries.some((other) => hasData(result.job, other))
    ) {
      // The change came from this form, so the newer text can replace it.
      setSavedJob(result.job);
      return correct(result.job, data);
    }
    return result;
  }

  if (newestJob === "unknown") return <QueueScreen queue={queue} canAdd />;
  return (
    <>
      <BackButton firstAddress={jobAddress(jobId)} isDisabled={isSaving} />
      {/* Without the list of mechanics, the form would offer too few people. */}
      {job === undefined || queue.data === undefined || isClosed ? (
        <Loading title={text.jobForm.correctTitle} queue={queue} note={text.job.loading} />
      ) : (
        <CorrectJob
          job={job}
          mechanics={queue.data.mechanics}
          onCorrect={async ({ namedMechanic, repairMechanic, ...input }) => {
            const data = {
              ...input,
              namedMechanicId: namedMechanic?.id ?? null,
              repairMechanicId: repairMechanic?.id ?? null,
            };
            onSaving(true);
            const result = await correct(savedJob ?? job, data);
            onSaving(false);
            if (result.outcome === "changed" || result.outcome === "job_changed") leave();
            return result.outcome === "mechanic_unavailable" ? result.field : undefined;
          }}
        />
      )}
    </>
  );
}

function hasData(job: StaffJob, data: CorrectionData): boolean {
  return (
    data.plate === job.plate &&
    data.customerName === job.customerName &&
    data.problem === job.problem &&
    data.status === job.status &&
    data.namedMechanicId === (job.namedMechanic?.id ?? null) &&
    data.repairMechanicId === (job.repairMechanic?.id ?? null)
  );
}

interface AddScreenProps {
  readonly staffId: number;
  readonly queue: LiveQueue;
  readonly isSaving: boolean;
  readonly onSaving: (isSaving: boolean) => void;
  readonly onSaved: (job: QueueJob) => void;
}

function AddScreen(props: AddScreenProps): JSX.Element {
  const { staffId, queue, isSaving, onSaving, onSaved } = props;
  // The server saves a request with the same number one time only. If an answer is lost and the person
  // tries again with the same text, the number stays the same. A different text gets a new number, and
  // the server also gets the numbers before it. Then it can ask if an earlier try is already saved.
  const requestNumbersRef = useRef(new Map<string, string>());

  // Without the list of mechanics, the form would offer "Siapa saja" only.
  if (queue.data === undefined) return <Loading title={text.jobForm.addTitle} queue={queue} />;
  return (
    <>
      <BackButton firstAddress={queueAddress} isDisabled={isSaving} />
      <AddJob
        mechanics={queue.data.mechanics}
        onAdd={async ({ plate, customerName, problem, namedMechanic }, acceptsSecondJob) => {
          const job = { plate, customerName, problem, namedMechanicId: namedMechanic?.id ?? null };
          const content = JSON.stringify(job);
          const requestNumber = requestNumbersRef.current.get(content) ?? crypto.randomUUID();
          requestNumbersRef.current.set(content, requestNumber);
          const earlierRequestNumbers = [...requestNumbersRef.current.values()].filter(
            (number) => number !== requestNumber,
          );
          onSaving(true);
          const result = await saveNewJob(
            { ...job, requestNumber, earlierRequestNumbers, acceptsSecondJob },
            staffId,
          );
          onSaving(false);
          if (result.outcome === "saved") onSaved(result.job);
          // The list of mechanics in the form is too old.
          if (result.outcome === "mechanic_unavailable") void queue.update();
          return result;
        }}
      />
    </>
  );
}
