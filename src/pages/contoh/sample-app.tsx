import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { isOpenState, type StatusChange } from "../../shared/job.ts";
import { jobsInRepairOf, neededMechanic } from "../../shared/queue-rules.ts";
import { dayOf } from "../../shared/shop-day.ts";
import { isLastOwner } from "../../shared/staff-record.ts";
import type { StaffRole } from "../../shared/staff.ts";
import { needsQuestion, permittedChanges } from "../../shared/status-rules.ts";
import { Customer } from "../screens/customer.tsx";
import { JobDetail } from "../screens/job-detail.tsx";
import { AddJob, CorrectJob } from "../screens/job-form.tsx";
import { MyWork, TakenMessage } from "../screens/my-work.tsx";
import { Navigation } from "../screens/navigation.tsx";
import type { Job, JobsToAskAbout } from "../screens/job.ts";
import { BackButton } from "../screens/parts.tsx";
import { QrCodeScreen } from "../screens/qr-code.tsx";
import { Queue } from "../screens/queue.tsx";
import { Report } from "../screens/report.tsx";
import type { ReturnResult } from "../screens/return-job.tsx";
import { Search } from "../screens/search.tsx";
import { addDays } from "../screens/shop-time.ts";
import { SignIn } from "../screens/sign-in.tsx";
import { AddStaff, StaffDetail, StaffList } from "../screens/staff.tsx";
import { Tv } from "../screens/tv.tsx";
import { ignoreTaps } from "../ignore-taps.ts";
import { text } from "../text.ts";
import { leaveForm, useLastAddress } from "../use-hash.ts";
import { useShortTime } from "../use-short-time.ts";
import {
  customerAddress,
  staffAddress,
  startAddress,
  tvAddress,
  useAddress,
  type Address,
  type StaffScreen,
} from "./address.ts";
import { sampleNow, samplePerson } from "./sample-data.ts";
import {
  addJob,
  changeMechanic,
  changeStaffMember,
  changeStatus,
  correctJob,
  firstSampleShop,
  makeChange,
  newTvCode,
  nextJobId,
  nextJobOf,
  reportOf,
  returnableJobsOf,
  returnJob,
  staffRecordsOf,
  statusAfterReturn,
  takeNext,
  type SampleShop,
} from "./sample-shop.ts";
import { Start } from "./start.tsx";

const today = dayOf(sampleNow);

/** The first item is the first screen after the sign-in. */
const navigation = {
  front_desk: ["queue", "search"],
  mechanic: ["my-work", "queue"],
  owner: ["queue", "report", "search", "staff"],
} as const satisfies Record<StaffRole, readonly StaffScreen[]>;

/** These screens come from a different screen, so they have a button to go back. */
const screensWithBack: readonly StaffScreen[] = [
  "job",
  "correct",
  "add",
  "staff-member",
  "add-staff",
];

type ChangeShop = (change: (shop: SampleShop) => SampleShop) => void;

export function SampleApp(): JSX.Element {
  const [shop, setShop] = useState(firstSampleShop);
  const address = useAddress();
  const lastAddress = useLastAddress(window.location.hash);
  const isMyWork = "screen" in address && address.screen === "my-work";
  const [takenJobId, setTakenJobId] = useShortTime<number>(isMyWork);

  return (
    <div class={address.role === "tv" ? "page dark" : isMyWork ? "page fixed-cards" : "page"}>
      <div class="top-row sample">
        <span>{text.sample.note}</span>
        {address.role !== "start" && <a href={startAddress}>{text.sample.changeRole}</a>}
      </div>
      <main>
        {"screen" in address && screensWithBack.includes(address.screen) && (
          <BackButton firstAddress={staffAddress(address.role, navigation[address.role][0])} />
        )}
        <Screen
          address={address}
          lastAddress={lastAddress}
          shop={shop}
          changeShop={(change) => {
            setShop(change);
            ignoreTaps();
          }}
          takenJobId={takenJobId}
          onTaken={setTakenJobId}
        />
      </main>
      {"screen" in address && address.screen !== "sign-in" && (
        <div class="page-end">
          {isMyWork && (
            <div class="messages">
              <TakenMessage
                mechanic={samplePerson.mechanic}
                jobs={shop.jobs}
                takenJobId={takenJobId}
              />
            </div>
          )}
          <Navigation
            screens={navigation[address.role]}
            current={address.screen}
            addressOf={(screen) => staffAddress(address.role, screen)}
          />
        </div>
      )}
    </div>
  );
}

interface ShopProps {
  /** The address of the screen before this one. */
  readonly lastAddress: string | undefined;
  readonly shop: SampleShop;
  readonly changeShop: ChangeShop;
  /** The job that the sample mechanic just took. */
  readonly takenJobId: number | undefined;
  readonly onTaken: (jobId: number | undefined) => void;
}

interface ScreenProps extends ShopProps {
  readonly address: Address;
}

function Screen({ address, ...props }: ScreenProps): JSX.Element {
  const { shop } = props;
  switch (address.role) {
    case "start":
      return <Start />;
    case "tv":
      return <Tv jobs={shop.jobs} />;
    case "customer": {
      const job = shop.jobs.find(({ id }) => id === Number(address.value));
      if (job === undefined) return <p>{text.sample.onlyOnOtherDevice}</p>;
      return <Customer job={job} jobs={shop.jobs} />;
    }
    case "front_desk":
    case "mechanic":
    case "owner":
      return (
        // A key makes a new form for each screen.
        <StaffArea
          key={`${address.screen}/${address.value}`}
          role={address.role}
          screen={address.screen}
          value={address.value}
          {...props}
        />
      );
  }
}

interface StaffAreaProps extends ShopProps {
  readonly role: StaffRole;
  readonly screen: StaffScreen;
  readonly value: string;
}

function StaffArea(props: StaffAreaProps): JSX.Element {
  const { role, screen, value, lastAddress, shop, changeShop, takenJobId, onTaken } = props;
  const [day, setDay] = useState(today);
  const person = samplePerson[role];
  const isFrontDesk = role !== "mechanic";
  const mechanics = shop.staff
    .filter((member) => member.roles.includes("mechanic") && !member.accessStopped)
    .map(({ id, name }) => ({ id, name }));
  const job = shop.jobs.find(({ id }) => id === Number(value));
  const staff = staffRecordsOf(shop);
  const member = staff.find(({ id }) => id === Number(value));

  function addressOf(newScreen: StaffScreen, newValue?: number | string): string {
    return staffAddress(role, newScreen, newValue);
  }
  function jobAddress(jobId: number): string {
    return addressOf("job", jobId);
  }
  function change(jobId: number, newChange: StatusChange, acceptsOneMore: boolean): JobsToAskAbout {
    const changedJob = shop.jobs.find(({ id }) => id === jobId);
    if (
      changedJob !== undefined &&
      !acceptsOneMore &&
      needsQuestion(newChange, changedJob, person.id)
    ) {
      const jobsInRepair = jobsInRepairOf(person.id, shop.jobs);
      if (jobsInRepair.length > 0) return jobsInRepair;
    }
    changeShop((old) => makeChange(old, jobId, newChange, person.name));
    return [];
  }
  /** Returns the shop after this change. */
  function move(jobId: number, mechanicId: number | null): SampleShop {
    const mechanic = mechanics.find(({ id }) => id === mechanicId) ?? null;
    const next = changeMechanic(shop, jobId, mechanic, person.name);
    changeShop((old) => changeMechanic(old, jobId, mechanic, person.name));
    return next;
  }
  function findOpenJob(plate: string): Job | undefined {
    return shop.jobs.find((other) => other.plate === plate && isOpenState(other.status));
  }
  function returnToQueue(
    closedJob: Job,
    acceptsSecondJob: boolean,
    mechanicId: number | null | undefined,
  ): ReturnResult {
    const field = neededMechanic(statusAfterReturn(closedJob));
    const oldMechanic = field && shop.staff.find(({ id }) => id === closedJob[field]?.id);
    if (field !== undefined && mechanicId === undefined && oldMechanic?.isRemoved === true) {
      return { outcome: "mechanic_unavailable", field };
    }
    const openJob = findOpenJob(closedJob.plate);
    if (openJob !== undefined && !acceptsSecondJob) {
      return { outcome: "plate_has_open_job", job: openJob };
    }
    const mechanic =
      mechanicId === undefined
        ? undefined
        : (mechanics.find(({ id }) => id === mechanicId) ?? null);
    changeShop((old) => returnJob(old, closedJob.id, mechanic, person.name));
    return { outcome: "finished" };
  }
  /** After a complete removal, the page has nothing to show about this person. */
  function leaveAfterRemoval(next: SampleShop, staffId: number): void {
    if (!staffRecordsOf(next).some(({ id }) => id === staffId)) {
      window.location.replace(addressOf("staff"));
    }
  }
  const jobIdsToMove = isFrontDesk
    ? staff.flatMap(({ jobsToMove }) => jobsToMove.map(({ id }) => id))
    : [];
  const returnableJobs = returnableJobsOf(shop);
  // An address with an unknown number, for example after a reload, shows the queue.
  const queue = (
    <Queue
      jobs={shop.jobs}
      jobIdsToMove={jobIdsToMove}
      returnableJobs={isFrontDesk ? returnableJobs : []}
      addAddress={isFrontDesk ? addressOf("add") : undefined}
      jobAddress={jobAddress}
    />
  );

  switch (screen) {
    case "sign-in":
      return (
        <SignIn
          lastName={person.name}
          note={text.sample.anyPin}
          needsPin={false}
          onSignIn={() => {
            window.location.hash = addressOf(navigation[role][0]);
            ignoreTaps();
            return undefined;
          }}
        />
      );
    case "queue":
      return queue;
    case "my-work":
      return (
        <MyWork
          mechanic={person}
          jobs={shop.jobs}
          takenJobId={takenJobId}
          onTakeNext={(acceptsOneMore) => {
            const jobsInRepair = jobsInRepairOf(person.id, shop.jobs);
            if (jobsInRepair.length > 0 && !acceptsOneMore) return jobsInRepair;
            changeShop((old) => takeNext(old, person));
            onTaken(nextJobOf(shop, person)?.id);
            return [];
          }}
          onChangeStatus={change}
        />
      );
    case "add":
      return (
        <AddJob
          mechanics={mechanics}
          onAdd={(input, acceptsSecondJob) => {
            const openJob = findOpenJob(input.plate);
            if (openJob !== undefined && !acceptsSecondJob) {
              return { outcome: "plate_has_open_job", job: openJob };
            }
            changeShop((old) => addJob(old, input, person.name));
            // "Back" must not open the form again.
            window.location.replace(addressOf("qr", nextJobId(shop)));
            return { outcome: "saved" };
          }}
        />
      );
    case "job":
      if (job === undefined) return queue;
      return (
        <JobDetail
          job={job}
          jobs={shop.jobs}
          changes={permittedChanges(job, { id: person.id, isFrontDesk })}
          onChangeStatus={(newChange, acceptsOneMore) => change(job.id, newChange, acceptsOneMore)}
          move={
            isFrontDesk && (job.status === "waiting" || jobIdsToMove.includes(job.id))
              ? {
                  mechanics,
                  onMove: (mechanicId) => {
                    move(job.id, mechanicId);
                    return true;
                  },
                }
              : undefined
          }
          frontDesk={
            isFrontDesk
              ? {
                  correctAddress: addressOf("correct", job.id),
                  qrCodeAddress: addressOf("qr", job.id),
                  onCancel: () => {
                    changeShop((old) => changeStatus(old, job.id, "cancelled", person.name));
                  },
                  returnJob: returnableJobs.includes(job)
                    ? {
                        mechanics,
                        onReturn: (acceptsSecondJob, mechanicId) =>
                          returnToQueue(job, acceptsSecondJob, mechanicId),
                      }
                    : undefined,
                }
              : undefined
          }
        />
      );
    case "correct":
      if (job === undefined || !isOpenState(job.status)) return queue;
      return (
        <CorrectJob
          job={job}
          mechanics={mechanics}
          onCorrect={(correction) => {
            const field = neededMechanic(correction.status);
            const mechanic = field && shop.staff.find(({ id }) => id === correction[field]?.id);
            // As on the server, a job that goes back into repair needs a person who can do it.
            if (field !== neededMechanic(job.status) && mechanic?.isRemoved === true) return field;
            changeShop((old) => correctJob(old, job.id, correction, person.name));
            leaveForm(jobAddress(job.id), lastAddress);
            return undefined;
          }}
        />
      );
    case "qr":
      if (job === undefined) return queue;
      return (
        <QrCodeScreen
          plate={job.plate}
          customerAddress={new URL(customerAddress(job.id), window.location.href).href}
          doneAddress={addressOf("queue")}
        />
      );
    case "report":
      return (
        <Report
          day={day}
          isToday={day === today}
          report={reportOf(shop, day)}
          onMove={(days) => {
            setDay(addDays(day, days));
          }}
        />
      );
    case "search":
      return (
        <Search
          query={value}
          results={
            value === ""
              ? []
              : shop.jobs.filter(({ plate }) => plate.includes(value)).sort((a, b) => b.id - a.id)
          }
          jobAddress={jobAddress}
          onSearch={(query) => {
            window.location.hash = addressOf("search", query);
          }}
        />
      );
    case "staff":
      return (
        <StaffList
          staff={staff}
          addAddress={addressOf("add-staff")}
          memberAddress={(id) => addressOf("staff-member", id)}
          tv={{
            address: `${window.location.host}/tv/${shop.tvCode}`,
            openAddress: tvAddress,
            onNewAddress: () => {
              changeShop(newTvCode);
            },
          }}
        />
      );
    case "add-staff":
      return (
        <AddStaff
          memberAddress={(id) => addressOf("staff-member", id)}
          usedNames={shop.staff.filter(({ isRemoved }) => !isRemoved).map(({ name }) => name)}
          onAdd={({ name, roles }) => {
            changeShop((old) => {
              const id = Math.max(...old.staff.map((other) => other.id)) + 1;
              const person = { id, name, roles, accessStopped: false, isRemoved: false };
              return { ...old, staff: [...old.staff, person] };
            });
            window.location.replace(addressOf("staff"));
            return { outcome: "saved" };
          }}
        />
      );
    case "staff-member":
      if (member === undefined) return queue;
      return (
        <StaffDetail
          member={member}
          isLastOwner={isLastOwner(member, staff)}
          isSelf={member.id === person.id}
          jobAddress={jobAddress}
          mechanics={mechanics}
          onNewPin={() => {
            changeShop((old) => changeStaffMember(old, member.id, { accessStopped: false }));
            return true;
          }}
          onStopAccess={() => {
            changeShop((old) => changeStaffMember(old, member.id, { accessStopped: true }));
            return true;
          }}
          onRemove={() => {
            const removed = { accessStopped: true, isRemoved: true };
            changeShop((old) => changeStaffMember(old, member.id, removed));
            leaveAfterRemoval(changeStaffMember(shop, member.id, removed), member.id);
            return true;
          }}
          onMoveJob={(movedJob, mechanicId) => {
            leaveAfterRemoval(move(movedJob.id, mechanicId), member.id);
            return true;
          }}
        />
      );
  }
}
