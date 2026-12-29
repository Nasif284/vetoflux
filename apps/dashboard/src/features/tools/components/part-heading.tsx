import { toVisibleName } from "../lib/visible-text.ts";

export interface IPartHeadingProps {
  readonly field: string;
  readonly label: string;
}

export function PartHeading({ field, label }: IPartHeadingProps) {
  // Security: a name that the server chose keeps its case, so two names never look the same.
  const isServerName = field === label;

  return (
    <h3
      className={`font-mono text-label wrap-anywhere text-text-tertiary ${isServerName ? "" : "uppercase"}`}
    >
      {toVisibleName(label)}
    </h3>
  );
}
