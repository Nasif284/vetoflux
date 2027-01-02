import { IconInfo } from "../../../shared/ui/icons/info.tsx";

export function PolicyHowRulesCombine() {
  return (
    <div className="flex w-full items-start gap-8 rounded-md bg-bg-subtle px-16 py-12">
      <IconInfo size={16} className="mt-2 shrink-0 text-text-secondary" />
      <p className="min-w-0 flex-1 text-small text-text-secondary">
        Every enabled rule whose condition matches is collected and the strictest action wins:
        block, then require approval, then allow. Log only rules are recorded but never change the
        outcome. If no rule matches, the call is allowed. A tool that sends data out is still
        blocked when its session may have read untrusted content.
      </p>
    </div>
  );
}
