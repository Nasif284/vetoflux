import { useId } from "react";
import { Select } from "../../../shared/ui/select.tsx";
import type { IUpstreamSummary } from "../../upstreams/index.ts";

export interface IUpstreamFilterProps {
  /** `undefined` until they are loaded. */
  readonly upstreams: readonly IUpstreamSummary[] | undefined;
  /** Null means every upstream. */
  readonly upstreamId: string | null;
  readonly onChange: (upstreamId: string | null) => void;
}

const EVERY_UPSTREAM = "";

export function UpstreamFilter({ upstreams, upstreamId, onChange }: IUpstreamFilterProps) {
  const id = useId();
  const isListed = upstreams?.some((upstream) => upstream.id === upstreamId) === true;

  return (
    <Select
      id={id}
      label="Upstream"
      className="max-w-[320px]"
      value={upstreamId ?? EVERY_UPSTREAM}
      options={[
        { value: EVERY_UPSTREAM, label: "All upstreams" },
        // The upstream of the URL stays selected while the names load, or when it is gone.
        ...(upstreamId !== null && !isListed
          ? [
              {
                value: upstreamId,
                label: upstreams === undefined ? "Loading…" : "Unknown upstream",
              },
            ]
          : []),
        ...(upstreams ?? []).map(({ id: value, name: label }) => ({ value, label })),
      ]}
      onChange={(event) => {
        onChange(event.target.value === EVERY_UPSTREAM ? null : event.target.value);
      }}
    />
  );
}
