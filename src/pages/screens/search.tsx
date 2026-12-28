import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { formatPlate, normalizePlate } from "../../shared/plate.ts";
import { text } from "../text.ts";
import type { Job } from "./job.ts";
import { Field, StatusWord, readText } from "./parts.tsx";
import { formatTime } from "./shop-time.ts";

const minimumLength = 3;

interface SearchProps {
  /** The part of the plate that the person searched, or an empty text before the first search. */
  readonly query: string;
  /** The newest job is first. */
  readonly results: readonly Job[];
  readonly jobAddress: (jobId: number) => string;
  readonly onSearch: (query: string) => void;
}

export function Search({ query, results, jobAddress, onSearch }: SearchProps): JSX.Element {
  const [tooShort, setTooShort] = useState(false);
  return (
    <>
      <h1>{text.search.title}</h1>
      <form
        noValidate
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const newQuery = normalizePlate(readText(new FormData(event.currentTarget), "query"));
          setTooShort(newQuery.length < minimumLength);
          if (newQuery.length >= minimumLength) onSearch(newQuery);
        }}
      >
        <Field
          label={text.search.label}
          error={tooShort ? text.search.tooShort : undefined}
          hint={text.search.tooShort}
        >
          {(attributes) => (
            <input
              {...attributes}
              class="plate"
              name="query"
              defaultValue={formatPlate(query)}
              autocomplete="off"
              autocapitalize="characters"
            />
          )}
        </Field>
        <button type="submit">{text.search.submit}</button>
      </form>
      {query !== "" && results.length === 0 && <p role="status">{text.search.nothingFound}</p>}
      <ul class="results">
        {results.map((job) => (
          <li key={job.id}>
            <a class={`card ${job.status}`} href={jobAddress(job.id)}>
              <strong class="plate">{formatPlate(job.plate)}</strong>
              <StatusWord status={job.status} />
              <FirstTime job={job} />
              <span>{job.problem}</span>
              <span>{job.customerName ?? text.job.nameDeleted}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

function FirstTime({ job }: { readonly job: Job }): JSX.Element | null {
  const time = job.history[0]?.time;
  return time === undefined ? null : <span>{formatTime(time)}</span>;
}
