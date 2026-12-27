import { type Control, useWatch } from "react-hook-form";
import { Card } from "../../../shared/ui/card.tsx";
import { CodeBlock } from "../../../shared/ui/code-block.tsx";
import type { AddUpstreamInput } from "../interfaces/upstreams.interfaces.ts";
import {
  type AddUpstreamFormValues,
  UPSTREAM_NAME_PATTERN,
} from "../validators/add-upstream.schema.ts";

export interface RunWrapperCardProps {
  readonly control: Control<AddUpstreamFormValues, unknown, AddUpstreamInput>;
}

const EXAMPLE_NAME = "local-files";

function wrapperCommand(name: string): string {
  return [
    "export VETOFLUX_API_KEY=vf_live_…",
    "export VETOFLUX_URL=https://gateway.vetoflux.dev",
    "",
    `npx @vetoflux/wrap --upstream ${name} -- \\`,
    "  npx -y @modelcontextprotocol/server-filesystem ./data",
  ].join("\n");
}

export function RunWrapperCard({ control }: RunWrapperCardProps) {
  const name = useWatch({ control, name: "name" });

  return (
    <Card
      title="3 · Run the wrapper"
      description="Add the upstream, then run this where your agent runs. Vetoflux stores no credential for this server: it keeps its own secrets on your machine, and the wrapper checks every message with the gateway before it passes."
    >
      <CodeBlock
        title="terminal"
        // Security: only a valid name goes into a command that people paste into a shell.
        code={wrapperCommand(UPSTREAM_NAME_PATTERN.test(name) ? name : EXAMPLE_NAME)}
        copyLabel="Copy command"
      />
    </Card>
  );
}
