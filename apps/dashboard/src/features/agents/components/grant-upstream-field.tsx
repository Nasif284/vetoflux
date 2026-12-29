import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { KIND_LABELS, UpstreamStatuses, type IUpstreamSummary } from "../../upstreams/index.ts";

export interface IGrantUpstreamFieldProps {
  readonly id: string;
  readonly upstream: IUpstreamSummary | null;
  /** The upstreams to pick from; null when the grant exists and its upstream is fixed. */
  readonly choices: readonly IUpstreamSummary[] | null;
  readonly disabled: boolean;
  readonly onChange: (upstream: IUpstreamSummary | null) => void;
}

function upstreamLabel({ name, kind, status }: IUpstreamSummary): string {
  const label = `${name} · ${KIND_LABELS[kind]}`;
  return status === UpstreamStatuses.DISABLED ? `${label} · Disabled` : label;
}

export function GrantUpstreamField({
  id,
  upstream,
  choices,
  disabled,
  onChange,
}: IGrantUpstreamFieldProps) {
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
