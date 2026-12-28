import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { KIND_LABELS, UpstreamStatuses, type UpstreamSummary } from "../../upstreams/index.ts";

export interface GrantUpstreamFieldProps {
  readonly id: string;
  readonly upstream: UpstreamSummary | null;
  /** The upstreams to pick from; null when the grant exists and its upstream is fixed. */
  readonly choices: readonly UpstreamSummary[] | null;
  readonly disabled: boolean;
  readonly onChange: (upstream: UpstreamSummary | null) => void;
}

function upstreamLabel({ name, kind, status }: UpstreamSummary): string {
  const label = `${name} · ${KIND_LABELS[kind]}`;
  return status === UpstreamStatuses.DISABLED ? `${label} · Disabled` : label;
}

export function GrantUpstreamField({
  id,
  upstream,
  choices,
  disabled,
  onChange,
}: GrantUpstreamFieldProps) {
  if (choices === null) {
    const label = upstream === null ? "" : upstreamLabel(upstream);
    return <TextField id={id} label="Upstream" value={label} disabled />;
  }
  return (
    <Select
      id={id}
      label="Upstream"
      value={upstream?.id ?? ""}
      disabled={disabled}
      options={[
        { value: "", label: "Choose an upstream" },
        ...choices.map((choice) => ({ value: choice.id, label: upstreamLabel(choice) })),
      ]}
      onChange={(event) => {
        onChange(choices.find((choice) => choice.id === event.target.value) ?? null);
      }}
    />
  );
}
