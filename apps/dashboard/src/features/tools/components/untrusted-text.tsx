import type { TextSegment } from "../lib/visible-text.ts";

export interface UntrustedTextProps {
  readonly segments: readonly TextSegment[];
}

/** Security: the only place that shows text of a server, always as plain React text nodes. */
export function UntrustedText({ segments }: UntrustedTextProps) {
  // Security: in stored order, or right-to-left letters could turn "a → b" into "b → a".
  return (
    <bdo dir="ltr">
      {segments.map((segment, index) =>
        segment.kind === "code" ? (
          <span key={index} className="text-status-held">
            {segment.text}
          </span>
        ) : (
          segment.text
        ),
      )}
    </bdo>
  );
}
