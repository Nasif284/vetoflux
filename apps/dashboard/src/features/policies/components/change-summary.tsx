import { toVisibleString } from "../../tools/index.ts";
import type { IRuleDiff } from "../lib/compare-rules.ts";

export interface IChangeSummaryProps {
  readonly baseVersionNo: number | null;
  readonly diff: IRuleDiff;
}

interface IDiffRow {
  readonly label: string;
  readonly keys: readonly string[];
}

export function ChangeSummary({ baseVersionNo, diff }: IChangeSummaryProps) {
  const rows: readonly IDiffRow[] = [
    { label: "New", keys: diff.added },
    { label: "Changed", keys: diff.changed },
    { label: "Removed", keys: diff.removed },
    { label: "Switched off", keys: diff.switchedOff },
  ].filter((row) => row.keys.length > 0);

  const heading = baseVersionNo !== null ? `Changes since v${String(baseVersionNo)}` : "Changes";

  return (
    <div className="flex flex-col gap-6">
      <p className="text-small-medium text-text-primary">{heading}</p>
      {rows.length === 0 ? (
        <p className="text-small text-text-secondary">No rule changes.</p>
      ) : (
        <dl className="flex flex-col gap-4">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline gap-12 text-small">
              <dt className="w-[88px] shrink-0 text-text-secondary">{row.label}</dt>
              <dd className="min-w-0 flex-1 font-mono text-text-primary wrap-anywhere">
                {row.keys.map((key) => toVisibleString(key)).join(", ")}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
