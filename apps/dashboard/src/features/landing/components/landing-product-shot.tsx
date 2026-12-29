import type { ReactNode } from "react";
import { IconActivity } from "../../../shared/ui/icons/activity.tsx";
import { IconAgents } from "../../../shared/ui/icons/agents.tsx";
import { IconAudit } from "../../../shared/ui/icons/audit.tsx";
import { IconBell } from "../../../shared/ui/icons/bell.tsx";
import { IconChevronsUpDown } from "../../../shared/ui/icons/chevrons-up-down.tsx";
import { IconHome } from "../../../shared/ui/icons/home.tsx";
import { IconInbox } from "../../../shared/ui/icons/inbox.tsx";
import { IconInfo } from "../../../shared/ui/icons/info.tsx";
import { IconInsights } from "../../../shared/ui/icons/insights.tsx";
import { IconLock } from "../../../shared/ui/icons/lock.tsx";
import { IconPolicies } from "../../../shared/ui/icons/policies.tsx";
import { IconSettings } from "../../../shared/ui/icons/settings.tsx";
import { IconTools } from "../../../shared/ui/icons/tools.tsx";
import { IconTrendUp } from "../../../shared/ui/icons/trend-up.tsx";
import { IconUpstreams } from "../../../shared/ui/icons/upstreams.tsx";
import { Logo } from "../../../shared/ui/logo.tsx";
import { LANDING_PRODUCT_SHOT, type IProductShotTableRow } from "../constants/landing.content.ts";

function getSidebarIcon(id: string): ReactNode {
  switch (id) {
    case "activity":
      return <IconActivity size={16} />;
    case "approvals":
      return <IconInbox size={16} />;
    case "alerts":
      return <IconBell size={16} />;
    case "agents":
      return <IconAgents size={16} />;
    case "upstreams":
      return <IconUpstreams size={16} />;
    case "tools":
      return <IconTools size={16} />;
    case "policies":
      return <IconPolicies size={16} />;
    case "insights":
      return <IconInsights size={16} />;
    case "audit":
      return <IconAudit size={16} />;
    default:
      return <IconActivity size={16} />;
  }
}

function DecisionBadge({
  label,
  tone,
}: {
  readonly label: string;
  readonly tone: IProductShotTableRow["decisionTone"];
}) {
  const toneClasses =
    tone === "Approved"
      ? "bg-status-approved-bg text-status-approved"
      : tone === "Blocked"
        ? "bg-status-blocked-bg text-status-blocked"
        : tone === "Held"
          ? "bg-status-held-bg text-status-held"
          : "bg-status-info-bg text-status-info";

  const dotClasses =
    tone === "Approved"
      ? "bg-status-approved"
      : tone === "Blocked"
        ? "bg-status-blocked"
        : tone === "Held"
          ? "bg-status-held"
          : "bg-status-info";

  return (
    <span
      className={`inline-flex items-center gap-6 rounded-sm px-8 py-2 text-small-medium ${toneClasses}`}
    >
      <span className={`h-[6px] w-[6px] shrink-0 rounded-full ${dotClasses}`} />
      <span>{label}</span>
    </span>
  );
}

export function LandingProductShot() {
  return (
    <section
      aria-label="Vetoflux dashboard preview"
      className="flex w-full flex-col items-center px-16 lg:px-64"
    >
      <div className="w-full max-w-[1200px] overflow-hidden rounded-xl border border-border-default bg-bg-page shadow-overlay">
        <div className="flex items-center gap-8 border-b border-border-default bg-bg-subtle px-16 py-8">
          <div className="flex items-center gap-8">
            <span className="h-[10px] w-[10px] rounded-full bg-border-strong" />
            <span className="h-[10px] w-[10px] rounded-full bg-border-strong" />
            <span className="h-[10px] w-[10px] rounded-full bg-border-strong" />
          </div>
          <div className="flex flex-1 justify-center">
            <div className="inline-flex items-center gap-6 rounded-md border border-border-default bg-bg-page px-12 py-4">
              <span className="text-text-tertiary">
                <IconLock size={12} />
              </span>
              <span className="font-mono text-mono-small text-text-secondary">
                {LANDING_PRODUCT_SHOT.url}
              </span>
            </div>
          </div>
        </div>

        <div className="flex min-h-[660px] flex-col lg:flex-row">
          <aside className="flex w-full shrink-0 flex-col gap-2 border-b border-border-default bg-bg-subtle p-12 lg:w-sidebar lg:border-b-0 lg:border-r">
            <div className="p-8">
              <Logo variant="horizontal" size="sm" />
            </div>

            <div className="flex w-full items-center gap-8 rounded-md border border-border-default bg-bg-raised px-8 py-6">
              <span className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-sm bg-action-primary text-small-medium text-action-on-primary">
                {LANDING_PRODUCT_SHOT.workspaceInitial}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-body-medium text-text-primary">
                  {LANDING_PRODUCT_SHOT.workspaceName}
                </p>
                <p className="truncate text-small text-text-secondary">
                  {LANDING_PRODUCT_SHOT.workspaceEnv}
                </p>
              </div>
              <span className="shrink-0 text-text-tertiary">
                <IconChevronsUpDown size={16} />
              </span>
            </div>

            <div className="h-[8px] shrink-0" />

            <div className="flex h-row-compact items-center gap-8 rounded-md px-8 py-6 text-body text-text-secondary">
              <span className="shrink-0 text-text-primary">
                <IconHome size={16} />
              </span>
              <span>Home</span>
            </div>

            {LANDING_PRODUCT_SHOT.sidebarGroups.map((group) => (
              <div key={group.label} className="flex flex-col gap-2">
                <div className="px-8 pb-4 pt-16">
                  <p className="font-mono text-label uppercase text-text-tertiary">
                    {group.label}
                  </p>
                </div>
                {group.items.map((item) => (
                  <div
                    key={item.id}
                    className={
                      item.active === true
                        ? "flex h-row-compact items-center gap-8 rounded-md border border-border-default bg-bg-raised px-8 py-6 text-body-medium text-text-primary shadow-small"
                        : "flex h-row-compact items-center gap-8 rounded-md px-8 py-6 text-body text-text-secondary"
                    }
                  >
                    <span className="shrink-0 text-text-secondary">{getSidebarIcon(item.id)}</span>
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.count !== undefined ? (
                      <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-bg-muted px-6 text-small-medium text-text-secondary">
                        {item.count}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            ))}

            <div className="hidden flex-1 lg:block" />

            <div className="flex h-row-compact items-center gap-8 rounded-md px-8 py-6 text-body text-text-secondary">
              <span className="shrink-0 text-text-secondary">
                <IconSettings size={16} />
              </span>
              <span>Settings</span>
            </div>

            <div className="flex items-center gap-8 border-t border-border-default p-8">
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full border border-border-default bg-bg-muted text-body-medium text-text-primary">
                {LANDING_PRODUCT_SHOT.userInitials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-body-medium text-text-primary">
                  {LANDING_PRODUCT_SHOT.userName}
                </p>
                <p className="truncate text-small text-text-secondary">
                  {LANDING_PRODUCT_SHOT.userMeta}
                </p>
              </div>
              <span className="shrink-0 text-text-tertiary">
                <IconChevronsUpDown size={16} />
              </span>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col gap-20 p-24">
            <div className="flex flex-wrap items-center gap-12">
              <div className="min-w-0 flex-1">
                <p className="text-heading-1 text-text-primary">{LANDING_PRODUCT_SHOT.pageTitle}</p>
                <p className="text-small text-text-secondary">
                  {LANDING_PRODUCT_SHOT.pageSubtitle}
                </p>
              </div>
              <DecisionBadge label={LANDING_PRODUCT_SHOT.liveLabel} tone="Approved" />
              <div className="flex items-center gap-2 rounded-md bg-bg-muted p-2">
                {LANDING_PRODUCT_SHOT.timeRanges.map((range) => {
                  const isActive = range === LANDING_PRODUCT_SHOT.activeTimeRange;
                  return (
                    <span
                      key={range}
                      className={
                        isActive
                          ? "flex h-control-sm items-center rounded-sm border border-border-default bg-bg-raised px-8 py-4 text-small-medium text-text-primary shadow-small"
                          : "flex h-control-sm items-center rounded-sm px-8 py-4 text-small-medium text-text-secondary"
                      }
                    >
                      {range}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-12 sm:grid-cols-2 lg:grid-cols-4">
              {LANDING_PRODUCT_SHOT.kpis.map((kpi) => (
                <div
                  key={kpi.label}
                  className="flex flex-col gap-8 rounded-lg border border-border-default bg-bg-raised px-20 py-16"
                >
                  <div className="flex items-center justify-between gap-8">
                    <span className="text-small-medium text-text-secondary">{kpi.label}</span>
                    <span className="text-text-tertiary">
                      <IconInfo size={14} />
                    </span>
                  </div>
                  <div className="flex items-baseline gap-8">
                    <span className="text-heading-1 text-text-primary">{kpi.value}</span>
                    {kpi.delta !== undefined ? (
                      <span
                        className={
                          kpi.deltaTone === "approved"
                            ? "inline-flex items-center gap-2 text-small-medium text-status-approved"
                            : "text-small-medium text-text-secondary"
                        }
                      >
                        {kpi.deltaTone === "approved" ? <IconTrendUp size={14} /> : null}
                        <span>{kpi.delta}</span>
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            <div className="w-full overflow-x-auto rounded-lg border border-border-default bg-bg-raised">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border-default bg-bg-subtle">
                    {LANDING_PRODUCT_SHOT.tableHeaders.map((header, idx) => (
                      <th
                        key={header}
                        className={`px-12 py-8 text-small-medium text-text-secondary ${
                          idx === LANDING_PRODUCT_SHOT.tableHeaders.length - 1 ? "text-right" : ""
                        }`}
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {LANDING_PRODUCT_SHOT.tableRows.map((row) => (
                    <tr key={`${row.time}-${row.tool}`} className="border-b border-border-default">
                      <td className="h-row whitespace-nowrap px-12 py-8 font-mono text-mono-small text-text-primary">
                        {row.time}
                      </td>
                      <td className="h-row whitespace-nowrap px-12 py-8 text-body-medium text-text-primary">
                        {row.agent}
                      </td>
                      <td className="h-row whitespace-nowrap px-12 py-8 font-mono text-mono-small text-text-primary">
                        {row.tool}
                      </td>
                      <td className="h-row whitespace-nowrap px-12 py-8">
                        <DecisionBadge label={row.decision} tone={row.decisionTone} />
                      </td>
                      <td className="h-row whitespace-nowrap px-12 py-8 text-small text-text-secondary">
                        {row.rule}
                      </td>
                      <td className="h-row whitespace-nowrap px-12 py-8 text-right font-mono text-mono-small text-text-primary">
                        {row.latency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
