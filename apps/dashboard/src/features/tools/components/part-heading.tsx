import { toVisibleString } from "../lib/visible-text.ts";

export interface PartHeadingProps {
  readonly field: string;
  readonly label: string;
}

export function PartHeading({ field, label }: PartHeadingProps) {
  // Security: a name that the server chose keeps its case, so two names never look the same.
  const isServerName = field === label;

  return (
    <h3
      className={`font-mono text-label wrap-anywhere text-text-tertiary ${isServerName ? "" : "uppercase"}`}
    >
      {toVisibleString(label)}
    </h3>
  );
}
