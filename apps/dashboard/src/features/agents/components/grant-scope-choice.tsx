import { useId } from "react";
import { Radio } from "../../../shared/ui/radio.tsx";
import { ToolScopes } from "../constants/grant-limits.ts";
import type { GrantToolScope } from "../interfaces/agents.interfaces.ts";

export interface IGrantScopeChoiceProps {
  readonly scope: GrantToolScope;
  readonly listedLabel: string;
  readonly onChange: (scope: GrantToolScope) => void;
}

export function GrantScopeChoice({ scope, listedLabel, onChange }: IGrantScopeChoiceProps) {
  const id = useId();
  const options = [
    { value: ToolScopes.ALL, label: "All tools, including tools added later" },
    { value: ToolScopes.LISTED, label: listedLabel },
  ];

  return (
    <div role="radiogroup" aria-labelledby={`${id}-label`} className="flex flex-col gap-12">
      <span id={`${id}-label`} className="text-small-medium text-text-primary">
        Access
      </span>
      <div className="flex flex-col gap-8">
        {options.map(({ value, label }) => (
          <Radio
            key={value}
            id={`${id}-${value}`}
            name={id}
            value={value}
            label={label}
            checked={scope === value}
            onChange={() => {
              onChange(value);
            }}
          />
        ))}
      </div>
    </div>
  );
}
