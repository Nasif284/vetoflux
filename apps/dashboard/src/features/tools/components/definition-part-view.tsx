import { useMemo } from "react";
import { CodeBlock } from "../../../shared/ui/code-block.tsx";
import { isLong } from "../lib/approval-block.ts";
import type { IDefinitionPart } from "../lib/definition-parts.ts";
import { partSegments } from "../lib/part-text.ts";
import { lineCount } from "../lib/text-lines.ts";
import { escapeForCopy, toVisibleName } from "../lib/visible-text.ts";
import { PartHeading } from "./part-heading.tsx";
import { ShowAllLines } from "./show-all-lines.tsx";
import { UntrustedText } from "./untrusted-text.tsx";

export interface IDefinitionPartViewProps {
  readonly part: IDefinitionPart;
  readonly isOpen: boolean;
  readonly onOpen: () => void;
}

function blockTitle({ field, label }: IDefinitionPart): string {
  return field === label ? toVisibleName(field) : label.toLowerCase();
}

export function DefinitionPartView({ part, isOpen, onOpen }: IDefinitionPartViewProps) {
  const isFolded = isLong([part]) && !isOpen;
  // A definition can be long, and the page renders again at every click.
  const segments = useMemo(
    () => (part.text === null ? [] : partSegments(part.text, part, isFolded)),
    [part, isFolded],
  );

  if (part.text === null) {
    return (
      <div className="flex w-full flex-col gap-16">
        <PartHeading field={part.field} label={part.label} />
        <p className="text-body text-status-blocked">This part is too large or nested to show.</p>
      </div>
    );
  }
  const text = <UntrustedText segments={segments} />;
  const title = blockTitle(part);

  return (
    <div className="flex w-full flex-col gap-16">
      {part.format === "text" ? (
        <div className="flex w-full flex-col gap-16">
          <PartHeading field={part.field} label={part.label} />
          <pre className="font-sans text-body wrap-anywhere whitespace-pre-wrap text-text-primary">
            {part.text === "" ? <span className="text-text-tertiary">Empty</span> : text}
          </pre>
        </div>
      ) : (
        <CodeBlock title={title} code={escapeForCopy(part.text)} copyLabel={`Copy ${title}`}>
          {text}
        </CodeBlock>
      )}
      {isFolded ? <ShowAllLines lines={lineCount(part)} onOpen={onOpen} /> : null}
    </div>
  );
}
