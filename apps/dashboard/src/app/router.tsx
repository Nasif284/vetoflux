import { Navigate, Route, Routes } from "react-router";
import { AcceptInvitePage } from "../features/accept-invite/index.ts";
import { AgentDetailPage, AgentsPage } from "../features/agents/index.ts";
import {
  CompleteSignUpPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  SignInPage,
  SignUpPage,
} from "../features/auth/index.ts";
import { GetStartedNavItem, GetStartedPage } from "../features/get-started/index.ts";
import { LandingPage } from "../features/landing/index.ts";
import { MembersPage } from "../features/members/index.ts";
import {
  DraftBadge,
  PolicyEditorPage,
  PolicyPage,
  PolicyVersionsPage,
} from "../features/policies/index.ts";
import { NotFoundPage } from "../features/system/index.ts";
import {
  HeldToolsCount,
  ToolDetailPage,
  ToolsPage,
  UpstreamToolsTab,
} from "../features/tools/index.ts";
import { AddUpstreamPage, UpstreamDetailPage, UpstreamsPage } from "../features/upstreams/index.ts";
import {
  AppRedirectPage,
  CreateWorkspacePage,
  InviteTeamPage,
  JoinWorkspacePage,
  WorkspaceLayout,
} from "../features/workspaces/index.ts";
import { parseGatewayUrl } from "./gateway-url.ts";
import { RequireAuth } from "./require-auth.tsx";
import { RequireGuest } from "./require-guest.tsx";
import {
  addUpstreamPath,
  agentPath,
  agentsPath,
  getStartedPath,
  inviteTeamPath,
  newWorkspaceFromPath,
  policiesPath,
  policyDraftPath,
  policyVersionsPath,
  reviewToolsPath,
  ROUTES,
  toolPath,
  toolsPath,
  upstreamPath,
  upstreamsPath,
  workspaceMembersPath,
} from "./routes.ts";

export function AppRouter() {
  const gatewayUrl = parseGatewayUrl(import.meta.env.VITE_GATEWAY_URL);

  return (
    <Routes>
      <Route
        path={ROUTES.landing}
        element={<LandingPage loginPath={ROUTES.login} signUpPath={ROUTES.signUp} />}
      />
      <Route element={<RequireAuth />}>
        <Route
          path={ROUTES.app}
          element={
            <AppRedirectPage
              buildMembersPath={workspaceMembersPath}
              joinWorkspacePath={ROUTES.joinWorkspace}
              newWorkspacePath={ROUTES.newWorkspace}
            />
          }
        />
        <Route
          path={ROUTES.joinWorkspace}
          element={
            <JoinWorkspacePage
              appPath={ROUTES.app}
              newWorkspacePath={ROUTES.newWorkspace}
              buildMembersPath={workspaceMembersPath}
            />
          }
        />
        <Route
          path={ROUTES.newWorkspace}
          element={
            <CreateWorkspacePage
              buildInviteTeamPath={inviteTeamPath}
              buildMembersPath={workspaceMembersPath}
            />
          }
        />
        <Route
          path={ROUTES.inviteTeam}
          element={<InviteTeamPage buildMembersPath={getStartedPath} appPath={ROUTES.app} />}
        />
        <Route
          path={ROUTES.workspace}
          element={
            <WorkspaceLayout
              appPath={ROUTES.app}
              buildMembersPath={workspaceMembersPath}
              buildNewWorkspacePath={newWorkspaceFromPath}
              buildAgentsPath={agentsPath}
              buildUpstreamsPath={upstreamsPath}
              buildToolsPath={toolsPath}
              buildPoliciesPath={policiesPath}
              toolsCount={<HeldToolsCount />}
              policiesBadge={<DraftBadge />}
              setupItem={<GetStartedNavItem buildGetStartedPath={getStartedPath} />}
            />
          }
        >
          <Route index element={<Navigate to="settings/members" replace />} />
          <Route path="settings/members" element={<MembersPage />} />
          <Route
            path="get-started"
            element={
              <GetStartedPage
                gatewayUrl={gatewayUrl}
                buildAddUpstreamPath={addUpstreamPath}
                buildUpstreamPath={upstreamPath}
                buildToolPath={toolPath}
                buildAgentsPath={agentsPath}
                buildAgentPath={agentPath}
              />
            }
          />
          <Route path="agents" element={<AgentsPage buildAgentPath={agentPath} />} />
          <Route
            path="agents/:agentId"
            element={
              <AgentDetailPage buildAgentsPath={agentsPath} buildUpstreamPath={upstreamPath} />
            }
          />
          <Route
            path="upstreams"
            element={
              <UpstreamsPage
                buildUpstreamPath={upstreamPath}
                buildAddUpstreamPath={addUpstreamPath}
              />
            }
          />
          <Route
            path="upstreams/new"
            element={
              <AddUpstreamPage
                buildUpstreamsPath={upstreamsPath}
                buildUpstreamPath={upstreamPath}
              />
            }
          />
          <Route
            path="upstreams/:upstreamId"
            element={
              <UpstreamDetailPage
                buildUpstreamsPath={upstreamsPath}
                buildAgentPath={agentPath}
                renderToolsTab={(context) => (
                  <UpstreamToolsTab
                    {...context}
                    buildToolsPath={toolsPath}
                    buildToolPath={toolPath}
                  />
                )}
              />
            }
          />
          <Route path="tools" element={<ToolsPage buildToolPath={toolPath} />} />
          <Route
            path="tools/:toolId"
            element={
              <ToolDetailPage buildToolsPath={toolsPath} buildReviewToolsPath={reviewToolsPath} />
            }
          />
          <Route
            path="policies"
            element={
              <PolicyPage buildDraftPath={policyDraftPath} buildVersionsPath={policyVersionsPath} />
            }
          />
          <Route
            path="policies/draft"
            element={<PolicyEditorPage buildPoliciesPath={policiesPath} />}
          />
          <Route
            path="policies/versions"
            element={
              <PolicyVersionsPage
                buildPoliciesPath={policiesPath}
                buildDraftPath={policyDraftPath}
              />
            }
          />
        </Route>
      </Route>
      <Route element={<RequireGuest />}>
        <Route
          path={ROUTES.login}
          element={
            <SignInPage signUpPath={ROUTES.signUp} forgotPasswordPath={ROUTES.forgotPassword} />
          }
        />
        <Route path={ROUTES.signUp} element={<SignUpPage loginPath={ROUTES.login} />} />
      </Route>
      <Route element={<RequireGuest bootOnMount={false} />}>
        <Route
          path={ROUTES.completeSignUp}
          element={<CompleteSignUpPage signUpPath={ROUTES.signUp} loginPath={ROUTES.login} />}
        />
      </Route>
      {/* Security: no guest guard on either route, so a signed-in tab never redirects away
          from /reset-password and loses the fragment token. */}
      <Route
        path={ROUTES.forgotPassword}
        element={<ForgotPasswordPage loginPath={ROUTES.login} />}
      />
      <Route
        path={ROUTES.resetPassword}
        element={
          <ResetPasswordPage loginPath={ROUTES.login} forgotPasswordPath={ROUTES.forgotPassword} />
        }
      />
      <Route
        path={ROUTES.acceptInvite}
        element={
          <AcceptInvitePage
            appPath={ROUTES.app}
            loginPath={ROUTES.login}
            forgotPasswordPath={ROUTES.forgotPassword}
            buildMembersPath={workspaceMembersPath}
          />
        }
      />
      <Route path="*" element={<NotFoundPage homePath={ROUTES.app} />} />
    </Routes>
  );
}
