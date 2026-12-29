import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconBox } from "../../../shared/ui/icons/box.tsx";
import { ALL_STATUSES, type StatusFilter, ToolStatuses } from "../constants/tool-statuses.ts";

export interface IToolsEmptyProps {
  readonly status: StatusFilter;
  readonly onShowAll: () => void;
}

const EMPTY_COPY: Record<StatusFilter, { readonly title: string; readonly message: string }> = {
  [ToolStatuses.HELD]: {
    title: "Nothing is waiting for review.",
    message: "New and changed tools show up here after a sync.",
  },
  [ToolStatuses.ACTIVE]: {
    title: "No active tools",
    message: "A tool is active once its definition is approved.",
  },
  [ToolStatuses.DISABLED]: {
    title: "No disabled tools",
    message: "A tool that is turned off for every agent shows up here.",
  },
  [ALL_STATUSES]: {
    title: "No tools yet",
    message: "The tools of an upstream show up here after a sync.",
  },
};

export function ToolsEmpty({ status, onShowAll }: IToolsEmptyProps) {
  const { title, message } = EMPTY_COPY[status];

  return (
    <EmptyState
      icon={<IconBox size={20} />}
      title={title}
      message={message}
      action={
        status === ALL_STATUSES ? undefined : <Button onClick={onShowAll}>Show all tools</Button>
      }
    />
  );
}
