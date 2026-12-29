import { useEffect, useRef, useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { formatTime } from "../../../shared/lib/format-date.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { IconRefresh } from "../../../shared/ui/icons/refresh.tsx";
import { type FormLayout, FormLayouts } from "../constants/form-layouts.ts";
import { useTestConnection } from "../hooks/use-test-connection.ts";
import type { IConnectionTestResult } from "../interfaces/upstreams.interfaces.ts";
import { isTestAnswer, mapTestConnectionError } from "../messages/upstreams.messages.ts";
import { type AddUpstreamField, toTestConnectionInput } from "../validators/add-upstream.schema.ts";
import { ConnectionTestSuccess } from "./connection-test-success.tsx";
import { ErrorBanner } from "./error-banner.tsx";
import type { AddUpstreamForm } from "./upstream-connection-fields.tsx";

export interface ITestConnectionSectionProps {
  readonly workspaceId: string;
  readonly form: AddUpstreamForm;
  readonly layout?: FormLayout;
}

interface ITestOutcome {
  /** Null when the server was never asked. */
  readonly testedAt: Date | null;
  readonly result?: IConnectionTestResult;
  readonly error?: IDisplayError;
}

const CONNECTION_FIELDS: readonly AddUpstreamField[] = [
  "transport",
  "baseUrl",
  "authType",
  "authHeaderName",
  "secret",
  "username",
  "password",
];

export function TestConnectionSection({
  workspaceId,
  form,
  layout = FormLayouts.CARDS,
}: ITestConnectionSectionProps) {
  const isFlat = layout === FormLayouts.FLAT;
  const { run, isPending } = useTestConnection(workspaceId);
  const [outcome, setOutcome] = useState<ITestOutcome | null>(null);
  // Goes up with every edit, so an answer about older values is recognised and dropped.
  const valuesVersion = useRef(0);
  const { getValues, setError, subscribe, trigger } = form;

  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: ({ name }) => {
          if (name !== "name") {
            valuesVersion.current += 1;
            setOutcome(null);
          }
        },
      }),
    [subscribe],
  );

  async function test(): Promise<void> {
    setOutcome(null);
    if (!(await trigger([...CONNECTION_FIELDS], { shouldFocus: true }))) {
      return;
    }
    const testedVersion = valuesVersion.current;
    const input = toTestConnectionInput(getValues());
    const isCurrent = () => valuesVersion.current === testedVersion;
    run(input, {
      onDone: (result) => {
        if (isCurrent()) {
          setOutcome({ testedAt: new Date(), result });
        }
      },
      onFailed: (error) => {
        if (!isCurrent()) {
          return;
        }
        const mapped = mapTestConnectionError(error, input.authType);
        setOutcome({
          testedAt: isTestAnswer(error) ? new Date() : null,
          ...(mapped.banner !== undefined ? { error: mapped.banner } : {}),
        });
        applyFieldErrors(mapped.fieldErrors, CONNECTION_FIELDS, (field, message, shouldFocus) => {
          setError(field, { message }, { shouldFocus });
        });
      },
    });
  }

  function statusText(): string | null {
    if (outcome === null) {
      return isPending ? null : "Not tested yet";
    }
    return outcome.testedAt === null ? null : `Tested at ${formatTime(outcome.testedAt)}`;
  }

  const content = (
    <>
      <div className="flex w-full items-center gap-12">
        <Button
          variant="secondary"
          loading={isPending}
          icon={isFlat ? <IconRefresh size={16} /> : undefined}
          onClick={() => {
            void test();
          }}
        >
          Test connection
        </Button>
        <span role="status" className="text-small text-text-tertiary">
          {statusText()}
        </span>
      </div>
      {outcome?.result !== undefined ? (
        <ConnectionTestSuccess result={outcome.result} layout={layout} />
      ) : null}
      <ErrorBanner error={outcome?.error} />
    </>
  );

  return isFlat ? (
    <div className="flex w-full flex-col gap-24">{content}</div>
  ) : (
    <Card title="4 · Test connection">{content}</Card>
  );
}
