import type { JSX } from "preact";
import { openStates } from "../../shared/job.ts";
import { formatPlate } from "../../shared/plate.ts";
import type { Job } from "./job.ts";
import { StatusWord } from "./parts.tsx";

export function Tv({ jobs }: { readonly jobs: readonly Job[] }): JSX.Element {
  const openJobs = openStates.flatMap((status) => jobs.filter((job) => job.status === status));
  return (
    <ul class="tv">
      {openJobs.map((job) => (
        <li key={job.id} class={job.status}>
          <strong class="plate">{formatPlate(job.plate)}</strong>
          <StatusWord status={job.status} />
        </li>
      ))}
    </ul>
  );
}
