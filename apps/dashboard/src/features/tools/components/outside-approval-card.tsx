import { Card } from "../../../shared/ui/card.tsx";
import type { OpenParts } from "../hooks/use-open-parts.ts";
import type { DefinitionPart } from "../lib/definition-parts.ts";
import { DefinitionPartView } from "./definition-part-view.tsx";

export interface OutsideApprovalCardProps {
  readonly part: DefinitionPart;
  readonly openParts: OpenParts;
}

export function OutsideApprovalCard({ part, openParts }: OutsideApprovalCardProps) {
  return (
    <Card
      title="Not covered by the approval"
      description="This can change without a new review, and Vetoflux does not pass it to agents."
    >
      <DefinitionPartView
        part={part}
        isOpen={openParts.isOpen(part.field)}
        onOpen={() => {
          openParts.open(part.field);
        }}
      />
    </Card>
  );
}
