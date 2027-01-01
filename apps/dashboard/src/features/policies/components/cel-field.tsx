import { IconCheckCircle } from "../../../shared/ui/icons/check-circle.tsx";
import { IconClock } from "../../../shared/ui/icons/clock.tsx";
import { toVisibleLine, UntrustedText } from "../../tools/index.ts";

export interface ICelFieldProps {
  readonly id: string;
  readonly expression: string;
  readonly isValidated: boolean;
}

export function CelField({ id, expression, isValidated }: ICelFieldProps) {
  const lines = expression.split("\n");

  return (
    <div className="flex w-full flex-col gap-6">
      <label htmlFor={id} className="text-small-medium text-text-primary">
        Condition
      </label>
      <div
        id={id}
        className="w-full overflow-hidden rounded-md border border-border-default bg-bg-subtle"
      >
        <div className="overflow-x-auto py-4">
          {lines.map((line, index) => (
            <div
              key={`${String(index)}-${line}`}
              className="flex items-start gap-12 px-12 py-2 font-mono text-mono-small"
            >
              <span className="shrink-0 select-none text-text-tertiary">
                {String(index + 1)}
              </span>
              <code className="whitespace-pre text-text-primary">
                <UntrustedText segments={toVisibleLine(line, { format: "text" })} />
              </code>
            </div>
          ))}
        </div>
        <div className="flex w-full items-center gap-8 border-t border-border-default bg-bg-raised px-12 py-8">
          {isValidated ? (
            <>
              <IconCheckCircle size={14} className="shrink-0 text-status-approved" />
              <span className="text-small text-text-secondary">Valid</span>
            </>
          ) : (
            <>
              <IconClock size={14} className="shrink-0 text-text-secondary" />
              <span className="text-small text-text-secondary">Not checked yet</span>
            </>
          )}
        </div>
      </div>
      <p className="text-small text-text-secondary">
        Fields: agent, call, tool, args, session, pii, model, cost, sql. Write tool.name exactly as
        on the Tools page. A misspelt name matches nothing.
      </p>
    </div>
  );
}
