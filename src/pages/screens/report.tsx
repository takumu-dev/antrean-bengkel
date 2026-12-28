import type { JSX } from "preact";
import { text } from "../text.ts";
import { formatDay } from "./shop-time.ts";

export interface DayReport {
  readonly collected: number;
  /** The sum is the number of repairs done. */
  readonly repairsByMechanic: readonly { readonly name: string; readonly count: number }[];
}

interface ReportProps {
  readonly day: string;
  readonly isToday: boolean;
  readonly report: DayReport;
  /** Goes this number of days forward. */
  readonly onMove: (days: number) => void;
}

export function Report({ day, isToday, report, onMove }: ReportProps): JSX.Element {
  const repairsDone = report.repairsByMechanic.reduce((sum, { count }) => sum + count, 0);
  return (
    <>
      <h1>{text.report.title}</h1>
      <p class="day" role="status">
        {formatDay(day)}
      </p>
      <div class="side-by-side">
        <button
          type="button"
          class="second"
          onClick={() => {
            onMove(-1);
          }}
        >
          {text.report.dayBefore}
        </button>
        <button
          type="button"
          class="second"
          disabled={isToday}
          onClick={() => {
            onMove(1);
          }}
        >
          {text.report.dayAfter}
        </button>
      </div>
      <dl class="numbers">
        <div>
          <dt>{text.report.repairsDone}</dt>
          <dd>{text.motorcycles(repairsDone)}</dd>
        </div>
        <div>
          <dt>{text.report.collected}</dt>
          <dd>{text.motorcycles(report.collected)}</dd>
        </div>
      </dl>
      <h2>{text.report.forEachMechanic}</h2>
      {repairsDone === 0 ? (
        <p>{text.report.nothingDone}</p>
      ) : (
        <dl class="numbers">
          {report.repairsByMechanic.map(({ name, count }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{text.motorcycles(count)}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}
