import { IconAlert } from "../../../shared/ui/icons/alert.tsx";
import { IconCheckCircle } from "../../../shared/ui/icons/check-circle.tsx";
import { IconClock } from "../../../shared/ui/icons/clock.tsx";
import { toVisibleLine, UntrustedText } from "../../tools/index.ts";

export interface ICelFieldProps {
  readonly id: string;
  readonly expression: string;
  readonly isValidated: boolean;
  readonly isChecking?: boolean;
  readonly warning?: string;
  readonly canEdit: boolean;
  readonly error?: string;
  readonly onChange?: (expression: string) => void;
  readonly onBlur?: () => void;
}

export function CelField({
  id,
  expression,
  isValidated,
  isChecking = false,
  warning,
  canEdit,
  error,
  onChange,
  onBlur,
}: ICelFieldProps) {
  const lines = expression.split("\n");
  const hasError = error !== undefined;
  const lineCount = Math.max(lines.length, 1);

  return (
    <div className="flex w-full flex-col gap-6">
      <label htmlFor={id} className="text-small-medium text-text-primary">
        Condition
      </label>
      <div
        className={`w-full overflow-hidden rounded-md border bg-bg-subtle ${
          hasError
            ? "border-status-blocked"
            : canEdit
              ? "border-border-strong focus-within:border-text-primary"
              : "border-border-default"
        }`}
      >
        {canEdit ? (
          <div className="flex w-full items-stretch">
            <div
              aria-hidden="true"
              className="flex shrink-0 select-none flex-col items-end py-8 pl-12 pr-8 font-mono text-mono-small text-text-tertiary"
            >
              {Array.from({ length: lineCount }, (_, index) => (
                <span key={index}>{String(index + 1)}</span>
              ))}
            </div>
            <textarea
              id={id}
              value={expression}
              rows={Math.max(lineCount, 2)}
              wrap="off"
              spellCheck={false}
              aria-invalid={hasError ? true : undefined}
              onChange={(event) => {
                onChange?.(event.target.value);
              }}
              onBlur={onBlur}
              className="min-w-0 flex-1 resize-none overflow-x-auto whitespace-pre bg-transparent py-8 pr-12 font-mono text-mono-small text-text-primary focus:outline-none"
            />
          </div>
        ) : (
          <div id={id} className="overflow-x-auto py-4">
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
        )}

        <div className="flex w-full items-center gap-8 border-t border-border-default bg-bg-raised px-12 py-8">
          {hasError ? (
            <>
              <IconAlert size={14} className="shrink-0 text-status-blocked" />
              <span role="alert" className="text-small text-status-blocked">
                {error}
              </span>
            </>
          ) : isChecking ? (
            <>
              <IconClock size={14} className="shrink-0 text-text-secondary" />
              <span className="text-small text-text-secondary">Checking...</span>
            </>
          ) : warning !== undefined ? (
            <>
              <IconAlert size={14} className="shrink-0 text-status-held" />
              <span className="text-small text-status-held">{`Valid. ${warning}`}</span>
            </>
          ) : isValidated ? (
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
