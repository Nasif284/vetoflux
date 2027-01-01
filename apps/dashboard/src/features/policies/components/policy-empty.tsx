import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconPolicies } from "../../../shared/ui/icons/policies.tsx";

export interface IPolicyEmptyProps {
  readonly canManage: boolean;
  readonly hasDraft?: boolean;
  readonly isStarting?: boolean;
  readonly onAction?: () => void;
}

export function PolicyEmpty({
  canManage,
  hasDraft = false,
  isStarting = false,
  onAction,
}: IPolicyEmptyProps) {
  return (
    <EmptyState
      icon={<IconPolicies size={20} />}
      title="No policy is published"
      message="Every tool call is blocked until you publish one."
      action={
        canManage ? (
          <Button variant="primary" disabled={isStarting} onClick={onAction}>
            {hasDraft ? "Open draft" : "Start draft"}
          </Button>
        ) : undefined
      }
    />
  );
}
