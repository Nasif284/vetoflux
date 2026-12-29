import { Banner } from "../../../shared/ui/banner.tsx";
import { IconCheckCircle } from "../../../shared/ui/icons/check-circle.tsx";
import { type FormLayout, FormLayouts } from "../constants/form-layouts.ts";
import type { IConnectionTestResult } from "../interfaces/upstreams.interfaces.ts";

export interface IConnectionTestSuccessProps {
  readonly result: IConnectionTestResult;
  readonly layout?: FormLayout;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

export function ConnectionTestSuccess({
  result,
  layout = FormLayouts.CARDS,
}: IConnectionTestSuccessProps) {
  const tools = result.toolCount === 1 ? "tool" : "tools";
  const found = `${NUMBER_FORMATTER.format(result.toolCount)} ${tools} found in ${NUMBER_FORMATTER.format(result.durationMs)} ms.`;

  if (layout === FormLayouts.FLAT) {
    return <Banner tone="approved" title="Connected" message={`${found} Nothing is saved yet.`} />;
  }

  return (
    <div
      role="status"
      className="flex w-full items-start gap-8 rounded-md bg-status-approved-bg p-12"
    >
      <IconCheckCircle size={16} className="shrink-0 text-status-approved" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-small-medium text-status-approved">Connected</p>
        <p className="text-small text-text-secondary">
          {`${found} Nothing is saved until you add the upstream.`}
        </p>
      </div>
    </div>
  );
}
