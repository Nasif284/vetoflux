import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table.tsx";
import { PolicyHowRulesCombine } from "./policy-how-rules-combine.tsx";

export function PolicyLoading() {
  return (
    <>
      <PolicyHowRulesCombine />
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
          <SkeletonRows rows={5} columns={5} />
        </TableBody>
      </Table>
    </>
  );
}
