import { defaultErrorCopy } from "../../../shared/errors/error-copy.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { DiffLine } from "../../../shared/ui/diff-line.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";
import { toVisibleString } from "../../tools/index.ts";
import { usePolicyVersion } from "../hooks/use-policy-version.ts";
import type { IPolicyVersionSummary } from "../interfaces/policies.interfaces.ts";
import { buildDetailedRuleDiff } from "../lib/compare-rules.ts";

export interface ICompareCardProps {
  readonly workspaceId: string;
  readonly versions: readonly IPolicyVersionSummary[];
  readonly fromVersionNo: number;
  readonly toVersionNo: number;
  readonly onChangeFrom: (versionNo: number) => void;
  readonly onChangeTo: (versionNo: number) => void;
}

export function CompareCard({
  workspaceId,
  versions,
  fromVersionNo,
  toVersionNo,
  onChangeFrom,
  onChangeTo,
}: ICompareCardProps) {
  const fromQuery = usePolicyVersion(workspaceId, fromVersionNo);
  const toQuery = usePolicyVersion(workspaceId, toVersionNo);

  const options = versions.map((version) => ({
    value: String(version.versionNo),
    label: `v${String(version.versionNo)}`,
  }));

  const isLoading = fromQuery.isPending || toQuery.isPending;
  const error = fromQuery.error ?? toQuery.error;

  function renderComparisonBody() {
    if (isLoading) {
      return (
        <Table>
          <TableBody>
            <SkeletonRows rows={3} columns={1} />
          </TableBody>
        </Table>
      );
    }

    if (error !== null) {
      const errorCopy = defaultErrorCopy(error);
      return (
        <Banner
          tone={errorCopy.tone}
          title={errorCopy.title}
          message={errorCopy.message}
          action={
            <Button
              variant="ghost"
              size="sm"
              className="-mt-6 -mr-8"
              onClick={() => {
                if (fromQuery.isError) {
                  void fromQuery.refetch();
                }
                if (toQuery.isError) {
                  void toQuery.refetch();
                }
              }}
            >
              Retry
            </Button>
          }
        />
      );
    }

    if (fromQuery.data === undefined || toQuery.data === undefined) {
      return null;
    }

    const diff = buildDetailedRuleDiff(fromQuery.data.rules, toQuery.data.rules);

    if (diff.lines.length === 0) {
      return (
        <p className="text-body text-text-secondary">
          {`No rule differs between v${String(fromVersionNo)} and v${String(toVersionNo)}.`}
        </p>
      );
    }

    return (
      <div className="flex w-full flex-col gap-16">
        {diff.lines.map(({ key, kind, text }) => (
          <DiffLine key={key} kind={kind}>
            {toVisibleString(text)}
          </DiffLine>
        ))}
        {diff.unchangedCount > 0 ? (
          <p className="px-24 py-4 font-mono text-mono-small text-text-secondary">
            {`${String(diff.unchangedCount)} other ${diff.unchangedCount === 1 ? "rule" : "rules"} unchanged`}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <section
      aria-label="Compare versions"
      className="flex w-full flex-col gap-16 rounded-lg border border-border-default bg-bg-surface p-20"
    >
      <div className="flex flex-col gap-4">
        <h2 className="text-heading-3 text-text-primary">
          {`Compare v${String(fromVersionNo)} → v${String(toVersionNo)}`}
        </h2>
        <p className="text-small text-text-secondary">What changed between two versions</p>
      </div>

      <div className="grid w-full grid-cols-1 gap-12 md:grid-cols-2">
        <Select
          id="compare-from"
          label="From"
          value={String(fromVersionNo)}
          options={options}
          onChange={(event) => {
            onChangeFrom(Number(event.target.value));
          }}
        />
        <Select
          id="compare-to"
          label="To"
          value={String(toVersionNo)}
          options={options}
          onChange={(event) => {
            onChangeTo(Number(event.target.value));
          }}
        />
      </div>

      {renderComparisonBody()}
    </section>
  );
}
