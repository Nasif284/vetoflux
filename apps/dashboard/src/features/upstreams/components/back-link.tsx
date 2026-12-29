import { Link } from "react-router";
import { IconChevronLeft } from "../../../shared/ui/icons/chevron-left.tsx";

export interface BackLinkProps {
  readonly to: string;
  readonly label: string;
}

export function BackLink({ to, label }: BackLinkProps) {
  return (
    <Link
      to={to}
      className="flex items-center gap-6 self-start text-small-medium text-text-secondary hover:text-text-primary"
    >
      <IconChevronLeft size={16} />
      {label}
    </Link>
  );
}
