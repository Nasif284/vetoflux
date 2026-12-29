import type { UseFormRegisterReturn } from "react-hook-form";
import { Textarea } from "../../../shared/ui/textarea.tsx";
import { toToolNames } from "../validators/set-grant.schema.ts";

export interface IGrantToolNamesFieldProps {
  readonly id: string;
  readonly text: string;
  readonly error: string | undefined;
  readonly field: UseFormRegisterReturn;
}

const SPELLING_NOTE = "Vetoflux can't list these tools, so check the spelling.";

export function GrantToolNamesField({ id, text, error, field }: IGrantToolNamesFieldProps) {
  const noteId = `${id}-note`;
  const count = toToolNames(text).length;
  const countText = count === 0 ? "" : `${String(count)} ${count === 1 ? "name" : "names"}. `;

  return (
    <>
      <Textarea
        id={id}
        name={field.name}
        label="Tool names, one per line"
        isInvalid={error !== undefined}
        describedBy={noteId}
        inputRef={field.ref}
        onChange={(event) => {
          void field.onChange(event);
        }}
        onBlur={(event) => {
          void field.onBlur(event);
        }}
      />
      <p
        id={noteId}
        role={error === undefined ? undefined : "alert"}
        className={`text-small wrap-anywhere ${error === undefined ? "text-text-tertiary" : "text-status-blocked"}`}
      >
        {error ?? `${countText}${SPELLING_NOTE}`}
      </p>
    </>
  );
}
