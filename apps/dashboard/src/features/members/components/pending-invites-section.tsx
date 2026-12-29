import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Badge } from "../../../shared/ui/badge.tsx";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Pagination } from "../../../shared/ui/pagination.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import { ROLE_LABELS } from "../../workspaces/index.ts";
import type { IInvitesPageData, IInviteSummary } from "../interfaces/members.interfaces.ts";

export interface IPendingInvitesSectionProps {
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: IDisplayError | null;
  readonly data: IInvitesPageData | undefined;
  readonly onPageChange: (nextPage: number) => void;
  readonly onRetry: () => void;
  readonly onCancelInvite: (invite: IInviteSummary) => void;
}

const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function formatTwoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatInviteSent(invite: IInviteSummary): { readonly text: string; readonly isExpired: boolean } {
  const created = new Date(invite.createdAt);
  const expires = new Date(invite.expiresAt);
  const now = new Date();
  const timeText = Number.isNaN(created.getTime())
    ? ""
    : `${formatTwoDigits(created.getHours())}:${formatTwoDigits(created.getMinutes())}`;
  const sentPart = Number.isNaN(created.getTime())
    ? ""
    : isSameLocalDay(created, now)
      ? `Today ${timeText}`
      : `${DATE_FORMATTER.format(created)} ${timeText}`;

  const isExpired =
    invite.expired || (!Number.isNaN(expires.getTime()) && expires.getTime() <= now.getTime());
  if (isExpired) {
    return { text: sentPart, isExpired: true };
  }

  const remainingDays = Math.max(
    1,
    Math.ceil((expires.getTime() - now.getTime()) / 86_400_000),
  );
  const dayUnit = remainingDays === 1 ? "day" : "days";
  return {
    text: sentPart !== "" ? `${sentPart} · expires in ${String(remainingDays)} ${dayUnit}` : "",
    isExpired: false,
  };
}

export function PendingInvitesSection({
  isPending,
  isError,
  error,
  data,
  onPageChange,
  onRetry,
  onCancelInvite,
}: IPendingInvitesSectionProps) {
  return (
    <section className="flex flex-col gap-12">
      <div className="flex flex-col gap-2">
        <h2 className="text-heading-3 text-text-primary">Pending invites</h2>
        <p className="text-small text-text-secondary">Invite links work for 7 days</p>
      </div>

      {isPending ? (
        <div aria-label="Loading pending invites">
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell className="w-[380px]">Email</TableHeaderCell>
                <TableHeaderCell className="w-[200px]">Role</TableHeaderCell>
                <TableHeaderCell className="w-[276px]">Sent</TableHeaderCell>
                <TableHeaderCell className="w-[276px]">{null}</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {[0, 1].map((row) => (
                <TableRow key={row}>
                  <TableCell>
                    <div className="h-[12px] w-[160px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                  <TableCell>
                    <div className="h-[12px] w-[64px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                  <TableCell>
                    <div className="h-[12px] w-[120px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                  <TableCell>
                    <div className="h-[12px] w-[64px] animate-pulse rounded-sm bg-bg-subtle" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : isError && error !== null ? (
        <Banner
          tone={error.tone}
          title={error.title}
          message={error.message}
          action={
            <Button variant="ghost" size="sm" onClick={onRetry}>
              Retry
            </Button>
          }
        />
      ) : data === undefined || data.items.length === 0 ? (
        <div className="flex min-h-[48px] items-center rounded-md border border-border-default bg-bg-page px-16 py-12">
          <p className="text-small text-text-secondary">No pending invites</p>
        </div>
      ) : (
        <div className="flex flex-col gap-12">
          <Table>
          <TableHead>
            <TableRow>
              <TableHeaderCell className="w-[380px]">Email</TableHeaderCell>
              <TableHeaderCell className="w-[200px]">Role</TableHeaderCell>
              <TableHeaderCell className="w-[276px]">Sent</TableHeaderCell>
              <TableHeaderCell className="w-[276px]">
                <span className="sr-only">Actions</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {data.items.map((invite) => {
              const sent = formatInviteSent(invite);
              return (
                <TableRow key={invite.id}>
                  <TableCell>{invite.email}</TableCell>
                  <TableCell type="custom">
                    <Badge tone="neutral" label={ROLE_LABELS[invite.role]} showDot={false} />
                  </TableCell>
                  <TableCell type="custom">
                    <div className="flex items-center gap-8">
                      <span className="text-body text-text-secondary">{sent.text}</span>
                      {sent.isExpired ? <Badge tone="held" label="Expired" showDot={false} /> : null}
                    </div>
                  </TableCell>
                  <TableCell type="custom">
                    <Button
                      variant="ghost"
                      size="sm"
                      ariaLabel={`Cancel invite for ${invite.email}`}
                      onClick={() => {
                        onCancelInvite(invite);
                      }}
                    >
                      Cancel invite
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {data.meta.totalPages > 1 ? (
          <Pagination
            summary={`Showing ${String(
              (data.meta.page - 1) * data.meta.limit + 1,
            )}–${String(
              Math.min(data.meta.page * data.meta.limit, data.meta.totalItems),
            )} of ${String(data.meta.totalItems)}`}
            hasPrevious={data.meta.page > 1}
            hasNext={data.meta.page < data.meta.totalPages}
            onPrevious={() => {
              onPageChange(data.meta.page - 1);
            }}
            onNext={() => {
              onPageChange(data.meta.page + 1);
            }}
          />
        ) : null}
        </div>
      )}
    </section>
  );
}
