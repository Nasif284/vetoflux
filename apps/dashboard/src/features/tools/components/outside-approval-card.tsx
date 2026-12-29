import { Card } from "../../../shared/ui/card.tsx";
import type { IOpenParts } from "../hooks/use-open-parts.ts";
import type { IDefinitionPart } from "../lib/definition-parts.ts";
import { DefinitionPartView } from "./definition-part-view.tsx";

export interface IOutsideApprovalCardProps {
  readonly part: IDefinitionPart;
  readonly openParts: IOpenParts;
}

export function OutsideApprovalCard({ part, openParts }: IOutsideApprovalCardProps) {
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
