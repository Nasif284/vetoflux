import { IconCheckCircle } from "../../../shared/ui/icons/check-circle.tsx";
import type { ConnectionTestResult } from "../interfaces/upstreams.interfaces.ts";

export interface ConnectionTestSuccessProps {
  readonly result: ConnectionTestResult;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

export function ConnectionTestSuccess({ result }: ConnectionTestSuccessProps) {
  const tools = result.toolCount === 1 ? "tool" : "tools";

  return (
    <div
      role="status"
      className="flex w-full items-start gap-8 rounded-md bg-status-approved-bg p-12"
    >
      <IconCheckCircle size={16} className="shrink-0 text-status-approved" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-small-medium text-status-approved">Connected</p>
        <p className="text-small text-text-secondary">
          {`${NUMBER_FORMATTER.format(result.toolCount)} ${tools} found in ${NUMBER_FORMATTER.format(result.durationMs)} ms. Nothing is saved until you add the upstream.`}
        </p>
      </div>
    </div>
  );
}
