import { type ReactNode, useId } from "react";
import { Checkbox } from "../../../shared/ui/checkbox.tsx";
import { ToolMarks, type IToolSummary } from "../../tools/index.ts";

export interface IGrantToolListProps {
  readonly tools: readonly IToolSummary[];
  readonly tickedNames: readonly string[];
  readonly onToggle: (name: string, isTicked: boolean) => void;
}

function Row({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex items-center gap-8 border-b border-border-default px-12 py-8">
      {children}
    </div>
  );
}

export function GrantToolList({ tools, tickedNames, onToggle }: IGrantToolListProps) {
  const id = useId();
  const ticked = new Set(tickedNames);

  return (
    <div className="flex flex-col overflow-hidden rounded-md border border-border-default">
      {tools.length === 0 ? (
        <Row>
          <span className="text-small text-text-secondary">No tool matches this filter</span>
        </Row>
      ) : null}
      {tools.map((tool) => {
        const marksId = `${id}-${tool.id}`;
        return (
          <Row key={tool.id}>
            <Checkbox
              isCodeLabel
              label={tool.name}
              describedBy={marksId}
              checked={ticked.has(tool.name)}
              onChange={(isTicked) => {
                onToggle(tool.name, isTicked);
              }}
            />
            <ToolMarks id={marksId} tool={tool} />
          </Row>
        );
      })}
    </div>
  );
}
