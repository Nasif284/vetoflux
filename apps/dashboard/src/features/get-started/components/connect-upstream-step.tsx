import { type Ref, useState } from "react";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import {
  AddUpstreamForm,
  FormLayouts,
  KIND_LABELS,
  type UpstreamKind,
  UpstreamKinds,
  UpstreamStatusBadge,
  type IUpstreamSummary,
} from "../../upstreams/index.ts";
import { SetupSteps } from "../constants/setup-steps.ts";
import { SetupStepCard } from "./setup-step-card.tsx";
import { StepActions } from "./step-actions.tsx";

export interface IConnectUpstreamStepProps {
  readonly workspaceId: string;
  readonly upstreams: readonly IUpstreamSummary[];
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onSaved: (upstream: IUpstreamSummary) => void;
  readonly onAddAnother: () => void;
  readonly onContinue: () => void;
}

const DESCRIPTION =
  "Vetoflux sits between your code and the servers it calls. Add one now; you can add more from Upstreams at any time.";

export function ConnectUpstreamStep({
  workspaceId,
  upstreams,
  headingRef,
  onSaved,
  onAddAnother,
  onContinue,
}: IConnectUpstreamStepProps) {
  const [kind, setKind] = useState<UpstreamKind>(UpstreamKinds.MCP_REMOTE);

  return (
    <SetupStepCard
      step={SetupSteps.CONNECT_UPSTREAM}
      description={DESCRIPTION}
      headingRef={headingRef}
    >
      {upstreams.length === 0 ? (
        <AddUpstreamForm
          workspaceId={workspaceId}
          kind={kind}
          onKindChange={setKind}
          onSaved={onSaved}
          onAdded={onContinue}
          layout={FormLayouts.FLAT}
        />
      ) : (
        <>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Upstream</TableHeaderCell>
                <TableHeaderCell className="w-[200px]">Kind</TableHeaderCell>
                <TableHeaderCell className="w-[160px]">Status</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {upstreams.map((upstream) => (
                <TableRow key={upstream.id}>
                  <TableCell type="custom" className="py-12">
                    <span className="font-mono text-mono wrap-anywhere text-text-primary">
                      {upstream.name}
                    </span>
                  </TableCell>
                  <TableCell className="py-12">{KIND_LABELS[upstream.kind]}</TableCell>
                  <TableCell type="custom" className="py-12">
                    <UpstreamStatusBadge status={upstream.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <StepActions>
            <Button variant="secondary" onClick={onAddAnother}>
              Add another
            </Button>
            <Button icon={<IconChevronRight size={16} />} onClick={onContinue}>
              Continue
            </Button>
          </StepActions>
        </>
      )}
    </SetupStepCard>
  );
}
