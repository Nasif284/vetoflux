-- Lets an invitee read the workspace of the invite whose token they hold (docs/specs/
-- s4-workspaces.md §3.5, decided 9 Dec 2026).
--
-- Accepting an invite runs with only app.user_id and app.invite_token_hash set: the caller is
-- not a member yet, so neither tenant_isolation nor member_workspaces shows the workspace, and
-- AcceptInvite could never check that it is active. Setting app.workspace_id instead would give
-- a non-member the tenant rights on invites and memberships.
-- Security: read only, and only the one workspace named by the invite that own_invite shows (the
-- subquery runs under s4_app's own invites policies). No context means no rows.
-- Runs as s4_migrator. Reversible with down.sql beside this file, run by hand.

CREATE POLICY "invite_workspace" ON "workspaces"
  FOR SELECT TO s4_app
  USING ("id" IN (
    SELECT i."workspace_id" FROM "invites" AS i
    WHERE i."token_hash" = decode(NULLIF(current_setting('app.invite_token_hash', true), ''), 'hex')
  ));
