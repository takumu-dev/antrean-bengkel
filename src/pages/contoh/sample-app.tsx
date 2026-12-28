import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { Customer } from "../screens/customer.tsx";
import { isOpenState } from "../screens/job.ts";
import { JobDetail } from "../screens/job-detail.tsx";
import { AddJob, CorrectJob } from "../screens/job-form.tsx";
import { MyWork } from "../screens/my-work.tsx";
import { QrCodeScreen } from "../screens/qr-code.tsx";
import { Queue } from "../screens/queue.tsx";
import { Report } from "../screens/report.tsx";
import { Search } from "../screens/search.tsx";
import { addDays, dayOf } from "../screens/shop-time.ts";
import { SignIn } from "../screens/sign-in.tsx";
import { AddStaff, StaffDetail, StaffList } from "../screens/staff.tsx";
import type { StaffRole } from "../screens/staff-member.ts";
import { Tv } from "../screens/tv.tsx";
import { text } from "../text.ts";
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
  changeStaffMember,
  changeStatus,
  correctJob,
  firstSampleShop,
  newTvCode,
  nextJobId,
  reportOf,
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

  return (
    <div class={address.role === "tv" ? "page dark" : "page"}>
      <div class="sample-note">
        <span>{text.sample.note}</span>
        {address.role !== "start" && <a href={startAddress}>{text.sample.changeRole}</a>}
      </div>
      <main>
        {"screen" in address && screensWithBack.includes(address.screen) && (
          <BackButton role={address.role} />
        )}
        <Screen address={address} shop={shop} changeShop={setShop} />
      </main>
      {"screen" in address && address.screen !== "sign-in" && (
        <Navigation role={address.role} screen={address.screen} />
      )}
    </div>
  );
}

function BackButton({ role }: { readonly role: StaffRole }): JSX.Element {
  return (
    <button
      type="button"
      class="second back"
      onClick={() => {
        // A person can open an address directly. Then no earlier screen exists.
        if (window.history.length > 1) window.history.back();
        else window.location.hash = staffAddress(role, navigation[role][0]);
      }}
    >
      {text.back}
    </button>
  );
}

interface NavigationProps {
  readonly role: StaffRole;
  readonly screen: StaffScreen;
}

function Navigation({ role, screen }: NavigationProps): JSX.Element {
  return (
    <nav>
      {navigation[role].map((item) => (
        <a
          key={item}
          href={staffAddress(role, item)}
          aria-current={item === screen ? "page" : undefined}
        >
          {text.navigation[item]}
        </a>
      ))}
    </nav>
  );
}

interface ScreenProps {
  readonly address: Address;
  readonly shop: SampleShop;
  readonly changeShop: ChangeShop;
}

function Screen({ address, shop, changeShop }: ScreenProps): JSX.Element {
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
          shop={shop}
          changeShop={changeShop}
        />
      );
  }
}

interface StaffAreaProps {
  readonly role: StaffRole;
  readonly screen: StaffScreen;
  readonly value: string;
  readonly shop: SampleShop;
  readonly changeShop: ChangeShop;
}

function StaffArea({ role, screen, value, shop, changeShop }: StaffAreaProps): JSX.Element {
  const [day, setDay] = useState(today);
  const person = samplePerson[role];
  const isFrontDesk = role !== "mechanic";
  const mechanics = shop.staff
    .filter((member) => member.roles.includes("mechanic") && !member.accessStopped)
    .map((member) => member.name);
  const job = shop.jobs.find(({ id }) => id === Number(value));
  const member = shop.staff.find(({ id }) => id === Number(value));

  function addressOf(newScreen: StaffScreen, newValue?: number | string): string {
    return staffAddress(role, newScreen, newValue);
  }
  function jobAddress(jobId: number): string {
    return addressOf("job", jobId);
  }
  // An address with an unknown number, for example after a reload, shows the queue.
  const queue = (
    <Queue
      jobs={shop.jobs}
      addAddress={isFrontDesk ? addressOf("add") : undefined}
      jobAddress={jobAddress}
    />
  );

  switch (screen) {
    case "sign-in":
      return (
        <SignIn
          lastName={person}
          note={text.sample.anyPin}
          onSignIn={() => {
            window.location.hash = addressOf(navigation[role][0]);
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
          onTakeNext={() => {
            changeShop((old) => takeNext(old, person));
          }}
          onChangeStatus={(jobId, status) => {
            changeShop((old) => changeStatus(old, jobId, status, person));
          }}
        />
      );
    case "add":
      return (
        <AddJob
          mechanics={mechanics}
          openJobs={shop.jobs.filter(({ status }) => isOpenState(status))}
          onAdd={(input) => {
            changeShop((old) => addJob(old, input, person));
            // "Back" must not open the form again.
            window.location.replace(addressOf("qr", nextJobId(shop)));
          }}
        />
      );
    case "job":
      if (job === undefined) return queue;
      return (
        <JobDetail
          job={job}
          jobs={shop.jobs}
          now={sampleNow}
          isFrontDesk={isFrontDesk}
          canChangeStatus={isFrontDesk || job.repairMechanic === person}
          correctAddress={addressOf("correct", job.id)}
          qrCodeAddress={addressOf("qr", job.id)}
          onChangeStatus={(status) => {
            changeShop((old) => changeStatus(old, job.id, status, person));
          }}
        />
      );
    case "correct":
      if (job === undefined || !isOpenState(job.status)) return queue;
      return (
        <CorrectJob
          job={job}
          mechanics={mechanics}
          onCorrect={(correction) => {
            changeShop((old) => correctJob(old, job.id, correction, person));
            window.location.replace(jobAddress(job.id));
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
          staff={shop.staff}
          addAddress={addressOf("add-staff")}
          memberAddress={(id) => addressOf("staff-member", id)}
          tvAddress={`${window.location.host}/tv/${shop.tvCode}`}
          openTvAddress={tvAddress}
          onNewTvAddress={() => {
            changeShop(newTvCode);
          }}
        />
      );
    case "add-staff":
      return (
        <AddStaff
          usedNames={shop.staff.map(({ name }) => name)}
          onAdd={({ name, roles }) => {
            changeShop((old) => {
              const id = Math.max(...old.staff.map((other) => other.id)) + 1;
              return { ...old, staff: [...old.staff, { id, name, roles, accessStopped: false }] };
            });
            window.location.replace(addressOf("staff"));
          }}
        />
      );
    case "staff-member":
      if (member === undefined) return queue;
      return (
        <StaffDetail
          member={member}
          isLastOwner={
            member.roles.includes("owner") &&
            shop.staff.filter(({ roles }) => roles.includes("owner")).length === 1
          }
          onNewPin={() => {
            changeShop((old) => changeStaffMember(old, member.id, { accessStopped: false }));
          }}
          onStopAccess={() => {
            changeShop((old) => changeStaffMember(old, member.id, { accessStopped: true }));
          }}
          onRemove={() => {
            changeShop((old) => ({
              ...old,
              staff: old.staff.filter(({ id }) => id !== member.id),
            }));
            window.location.replace(addressOf("staff"));
          }}
        />
      );
  }
}
