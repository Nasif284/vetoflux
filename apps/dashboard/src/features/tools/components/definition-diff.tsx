import { useMemo } from "react";
import { DiffLine } from "../../../shared/ui/diff-line.tsx";
import { isLong } from "../lib/approval-block.ts";
import type { IPartChange } from "../lib/definition-changes.ts";
import type { IDefinitionPart } from "../lib/definition-parts.ts";
import { type IDiffRow, diffLines } from "../lib/line-diff.ts";
import { emptyRunLabel } from "../lib/part-text.ts";
import { FOLDED_HEAD_LINES, lineCount, markEmptyRuns, toLines } from "../lib/text-lines.ts";
import { type TextFormat, toVisibleLine } from "../lib/visible-text.ts";
import { PartHeading } from "./part-heading.tsx";
import { ShowAllLines } from "./show-all-lines.tsx";
import { UntrustedText } from "./untrusted-text.tsx";

export interface IDefinitionDiffProps {
  readonly change: IPartChange;
  readonly leftHeading: string;
  readonly rightHeading: string;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
}

interface IDiffSideProps {
  readonly heading: string;
  readonly part: IDefinitionPart | null;
  readonly rows: readonly IDiffRow[];
  readonly isFolded: boolean;
}

function DiffRows({
  rows,
  format,
}: {
  readonly rows: readonly IDiffRow[];
  readonly format: TextFormat;
}) {
  return markEmptyRuns(rows).map((row, index) => (
    <DiffLine key={index} kind={row.kind}>
      <UntrustedText
        segments={
          row.emptyLines !== undefined
            ? [{ kind: "code", text: emptyRunLabel(row.emptyLines) }]
            : toVisibleLine(row.text, { format, showNonAscii: row.showNonAscii })
        }
      />
    </DiffLine>
  ));
}

function sideNote(part: IDefinitionPart | null): string | null {
  if (part === null) {
    return "Not sent";
  }
  if (part.text === null) {
    return "This part is too large or nested to show.";
  }
  return part.text === "" ? "Empty" : null;
}

function DiffSide({ heading, part, rows, isFolded }: IDiffSideProps) {
  const note = sideNote(part);

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-md border border-border-default">
      <p className="border-b border-border-default bg-bg-subtle px-12 py-8 text-small-medium text-text-secondary">
        {heading}
      </p>
      {note !== null ? <p className="px-12 py-4 text-small text-text-tertiary">{note}</p> : null}
      {note === null && part !== null ? (
        <DiffRows rows={isFolded ? rows.slice(0, FOLDED_HEAD_LINES) : rows} format={part.format} />
      ) : null}
      {isFolded ? <p className="px-12 py-4 text-small text-text-tertiary">…</p> : null}
    </div>
  );
}

function linesOf(part: IDefinitionPart | null): string[] {
  return part === null || part.text === null ? [] : toLines(part.text);
}

export function DefinitionDiff({
  change,
  leftHeading,
  rightHeading,
  isOpen,
  onOpen,
}: IDefinitionDiffProps) {
  const { field, label, before, after } = change;
  const diff = useMemo(() => diffLines(linesOf(before), linesOf(after)), [before, after]);
  const isFolded = isLong([before, after]) && !isOpen;

  return (
    <div className="flex w-full flex-col gap-16">
      <PartHeading field={field} label={label} />
      <div className="flex w-full items-start gap-16">
        <DiffSide heading={leftHeading} part={before} rows={diff.left} isFolded={isFolded} />
        <DiffSide heading={rightHeading} part={after} rows={diff.right} isFolded={isFolded} />
      </div>
      {isFolded ? (
        <ShowAllLines lines={Math.max(lineCount(before), lineCount(after))} onOpen={onOpen} />
      ) : null}
    </div>
  );
}
