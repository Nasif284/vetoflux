import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconPolicies } from "../../../shared/ui/icons/policies.tsx";

export interface IPolicyEmptyProps {
  readonly canManage: boolean;
}

export function PolicyEmpty({ canManage }: IPolicyEmptyProps) {
  return (
    <EmptyState
      icon={<IconPolicies size={20} />}
      title="No policy is published"
      message="Every tool call is blocked until you publish one."
      action={canManage ? <Button variant="primary">Start draft</Button> : undefined}
    />
  );
}
