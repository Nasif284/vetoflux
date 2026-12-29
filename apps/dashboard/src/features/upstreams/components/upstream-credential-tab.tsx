import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconRefresh } from "../../../shared/ui/icons/refresh.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import { AuthTypes } from "../constants/auth-types.ts";
import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { authLabel } from "../messages/credential-label.messages.ts";
import { Note } from "./note.tsx";

export interface IUpstreamCredentialTabProps {
  readonly upstream: IUpstreamSummary;
  readonly canManage: boolean;
  readonly onRotate: () => void;
}

export function UpstreamCredentialTab({
  upstream,
  canManage,
  onRotate,
}: IUpstreamCredentialTabProps) {
  const hasCredential = upstream.authType !== AuthTypes.NONE;
  const hint = upstream.credentialHint ?? "";

  return (
    <div className="flex w-full flex-col gap-24">
      <div className="flex w-full items-center gap-16">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h2 className="text-heading-3 text-text-primary">Credential</h2>
          <p className="text-small text-text-secondary">
            {hasCredential
              ? `${authLabel(upstream.kind, upstream.authType)} sent to the server on every forwarded call. Stored encrypted; never shown again after it is saved.`
              : "Vetoflux sends no credential to this server."}
          </p>
        </div>
        {canManage ? (
          <Button icon={hasCredential ? <IconRefresh size={16} /> : undefined} onClick={onRotate}>
            {hasCredential ? "Rotate credential" : "Add credential"}
          </Button>
        ) : null}
      </div>
      {hasCredential ? (
        <Table>
          <TableHead>
            <TableRow>
              <TableHeaderCell className="w-[160px]">Version</TableHeaderCell>
              <TableHeaderCell className="w-[560px]">State</TableHeaderCell>
              <TableHeaderCell className="w-[414px]">
                <span className="sr-only">Last characters</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            <TableRow>
              <TableCell type="custom" className="py-12">
                <span className="font-mono text-mono text-text-primary">
                  {`v${String(upstream.credentialVersion ?? 1)}`}
                </span>
              </TableCell>
              <TableCell type="custom" className="py-12">
                <div className="flex flex-col items-start gap-4">
                  <Badge tone="approved" label="Current" />
                  <span className="text-small text-text-tertiary">Used for every call</span>
                </div>
              </TableCell>
              <TableCell type="custom" className="py-12">
                {hint !== "" ? (
                  <span className="font-mono text-mono-small text-text-secondary">
                    {`Ends ••••${hint}`}
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      ) : null}
      <Note
        text={
          hasCredential
            ? "Vetoflux decrypts the credential only to forward a call or to sync tools. Agents, the dashboard and the audit log never see it."
            : "If the server starts to need one, add it with Add credential."
        }
      />
    </div>
  );
}
