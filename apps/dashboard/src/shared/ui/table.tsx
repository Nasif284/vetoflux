import type { ReactNode } from "react";

export interface ITableProps {
  readonly children: ReactNode;
  readonly className?: string;
}

export interface ITableSectionProps {
  readonly children: ReactNode;
}

export interface ITableHeaderCellProps {
  readonly children: ReactNode;
  readonly align?: "left" | "right";
  readonly className?: string;
}

export interface ITableCellProps {
  readonly children: ReactNode;
  readonly type?: "text" | "strong" | "mono" | "muted" | "number" | "custom";
  readonly className?: string;
}

const CELL_TYPE_CLASSES: Record<NonNullable<ITableCellProps["type"]>, string> = {
  text: "text-body text-text-primary",
  strong: "text-body-medium text-text-primary",
  mono: "font-mono text-mono-small text-text-primary",
  muted: "text-small text-text-secondary",
  number: "font-mono text-mono-small text-text-primary text-right",
  custom: "",
};

export function Table({ children, className = "" }: ITableProps) {
  return (
    <div
      className={`w-full overflow-x-auto rounded-lg border border-border-default bg-bg-raised ${className}`.trim()}
    >
      <table className="w-full border-collapse text-left">{children}</table>
    </div>
  );
}

export function TableHead({ children }: ITableSectionProps) {
  return <thead>{children}</thead>;
}

export function TableBody({ children }: ITableSectionProps) {
  return <tbody>{children}</tbody>;
}

export function TableRow({ children }: ITableSectionProps) {
  return <tr className="border-b border-border-default last:border-b-0">{children}</tr>;
}

export function TableHeaderCell({
  children,
  align = "left",
  className = "",
}: ITableHeaderCellProps) {
  return (
    <th
      scope="col"
      className={`border-b border-border-default bg-bg-subtle px-12 py-8 text-small-medium text-text-secondary ${
        align === "right" ? "text-right" : "text-left"
      } ${className}`.trim()}
    >
      {children}
    </th>
  );
}

export function TableCell({ children, type = "text", className = "" }: ITableCellProps) {
  return (
    <td className={`h-row px-12 py-8 align-middle ${CELL_TYPE_CLASSES[type]} ${className}`.trim()}>
      {children}
    </td>
  );
}
