import { useCurrentWorkspace } from "../../workspaces/index.ts";

export function MembersPage() {
  const workspace = useCurrentWorkspace();

  return (
    <div className="flex flex-col gap-24">
      <div className="flex flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Members</h1>
        <p className="text-body text-text-secondary">
          {workspace.name} workspace · changes apply to everyone in it
        </p>
      </div>
    </div>
  );
}
