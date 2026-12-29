import { useId } from "react";
import { Checkbox } from "../../../shared/ui/checkbox.tsx";

export interface IGrantMissingToolsProps {
  readonly names: readonly string[];
  readonly tickedNames: readonly string[];
  readonly onToggle: (name: string, isTicked: boolean) => void;
}

/** Granted tools that the server no longer has: shown until the person decides about them. */
export function GrantMissingTools({ names, tickedNames, onToggle }: IGrantMissingToolsProps) {
  const titleId = useId();
  const tickedCount = names.filter((name) => tickedNames.includes(name)).length;

  return (
    <div role="group" aria-labelledby={titleId} className="flex flex-col gap-12">
      <span id={titleId} className="text-small-medium text-text-primary">
        No longer on the server
      </span>
      <div className="flex flex-col overflow-hidden rounded-md border border-border-default">
        {names.map((name) => (
          <div key={name} className="flex border-b border-border-default px-12 py-8">
            <Checkbox
              isCodeLabel
              label={name}
              checked={tickedNames.includes(name)}
              onChange={(isTicked) => {
                onToggle(name, isTicked);
              }}
            />
          </div>
        ))}
      </div>
      {tickedCount > 0 ? (
        <p className="text-small text-text-tertiary">
          {tickedCount === 1
            ? "Untick this tool to save the grant."
            : "Untick these tools to save the grant."}
        </p>
      ) : null}
    </div>
  );
}
