import { Switch } from "../../../shared/ui/switch.tsx";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table.tsx";
import { toVisibleLine, toVisibleString, UntrustedText } from "../../tools/index.ts";
import type { IPolicyRule } from "../interfaces/policies.interfaces.ts";
import { RuleActionBadge } from "./rule-action-badge.tsx";

export interface IPolicyRulesTableProps {
  readonly rules: readonly IPolicyRule[];
}

function sortRules(rules: readonly IPolicyRule[]): IPolicyRule[] {
  return [...rules].sort((left, right) =>
    left.priority !== right.priority
      ? left.priority - right.priority
      : left.ruleKey.localeCompare(right.ruleKey),
  );
}

export function PolicyRulesTable({ rules }: IPolicyRulesTableProps) {
  const sortedRules = sortRules(rules);

  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell className="w-[300px]">Rule</TableHeaderCell>
          <TableHeaderCell className="w-[430px]">Condition (CEL)</TableHeaderCell>
          <TableHeaderCell className="w-[150px]">Action</TableHeaderCell>
          <TableHeaderCell className="w-[150px]">Route</TableHeaderCell>
          <TableHeaderCell className="w-[104px]">Enabled</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {sortedRules.map((rule) => {
          const subtitle = rule.description ?? rule.name;
          return (
            <TableRow key={rule.ruleKey}>
              <TableCell type="custom" className="w-[300px]">
                <div className="flex flex-col gap-4">
                  <span className="font-mono text-mono text-text-primary">
                    <UntrustedText segments={toVisibleLine(rule.ruleKey, { format: "text" })} />
                  </span>
                  <span className="text-small text-text-secondary">
                    <UntrustedText segments={toVisibleLine(subtitle, { format: "text" })} />
                  </span>
                </div>
              </TableCell>
              <TableCell type="custom" className="w-[430px]">
                <span className="font-mono text-mono-small text-text-secondary wrap-anywhere">
                  <UntrustedText segments={toVisibleLine(rule.expression, { format: "text" })} />
                </span>
              </TableCell>
              <TableCell type="custom" className="w-[150px]">
                <RuleActionBadge action={rule.action} />
              </TableCell>
              <TableCell type="custom" className="w-[150px]">
                {rule.approvalRoute !== null && rule.approvalRoute !== "" ? (
                  <span className="text-body text-text-primary">
                    {`→ ${toVisibleString(rule.approvalRoute)}`}
                  </span>
                ) : (
                  <span className="text-body text-text-tertiary">—</span>
                )}
              </TableCell>
              <TableCell type="custom" className="w-[104px]">
                <Switch checked={rule.isEnabled} disabled label={`Enable ${rule.ruleKey}`} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
