import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { type IDisplayError, defaultErrorCopy } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconChevronLeft } from "../../../shared/ui/icons/chevron-left.tsx";
import { IconPolicies } from "../../../shared/ui/icons/policies.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";
import { canManagePolicies, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { DiscardDialog } from "../components/discard-dialog.tsx";
import { DraftRuleRow } from "../components/draft-rule-row.tsx";
import { EditorHeader } from "../components/editor-header.tsx";
import { LeaveDraftDialog } from "../components/leave-draft-dialog.tsx";
import { PublishDialog } from "../components/publish-dialog.tsx";
import { RuleTemplatesDrawer } from "../components/rule-templates-drawer.tsx";
import { useActivePolicy } from "../hooks/use-active-policy.ts";
import { useCreateDraft } from "../hooks/use-create-draft.ts";
import { useDiscardDraft } from "../hooks/use-discard-draft.ts";
import { useDraft } from "../hooks/use-draft.ts";
import { useDraftLeaveGuard } from "../hooks/use-draft-leave-guard.ts";
import { useDraftValidation } from "../hooks/use-draft-validation.ts";
import { useEditedDraft } from "../hooks/use-edited-draft.ts";
import { usePolicyVersion } from "../hooks/use-policy-version.ts";
import { usePublishDraft } from "../hooks/use-publish-draft.ts";
import { useRuleTemplates } from "../hooks/use-rule-templates.ts";
import type { IPolicyVersion } from "../interfaces/policies.interfaces.ts";
import { comparePolicyRules } from "../lib/compare-rules.ts";
import {
  formatProblemWithLocation,
  formatProblemsBanner,
  formatRateLimitedMessage,
  formatWarningsBanner,
  getWarningMessage,
} from "../lib/validation-copy.ts";
import { isDraftExistsError, mapStartDraftError } from "../messages/policies.messages.ts";

export interface IPolicyEditorPageProps {
  readonly buildPoliciesPath: (slug: string) => string;
}

function isNotFoundError(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.status === 404;
}

export function PolicyEditorPage({ buildPoliciesPath }: IPolicyEditorPageProps) {
  const { workspaceId, slug, myRole } = useCurrentWorkspace();
  const navigate = useNavigate();
  const canManage = canManagePolicies(myRole);
  const draftQuery = useDraft(workspaceId);
  const isNoDraft = draftQuery.isError && isNotFoundError(draftQuery.error);
  const resetValidationFromServerRef = useRef<((serverDraft: IPolicyVersion) => void) | null>(null);
  const [closedDraftId, setClosedDraftId] = useState<string | null>(null);
  const { draft, editor, autosave } = useEditedDraft({
    workspaceId,
    closedDraftId,
    serverDraft: isNoDraft ? undefined : draftQuery.data,
    canEdit: canManage,
    onReplaceFromServer: (latestDraft) => {
      resetValidationFromServerRef.current?.(latestDraft);
    },
  });
  const activePolicyQuery = useActivePolicy(workspaceId);
  const hasNoActivePolicy = activePolicyQuery.isError && isNotFoundError(activePolicyQuery.error);
  const activePolicy = hasNoActivePolicy ? null : activePolicyQuery.data;
  const baseVersionQuery = usePolicyVersion(workspaceId, draft?.basedOnVersionNo ?? null);
  const templatesQuery = useRuleTemplates(
    null,
    editor.items.some(({ rule }) => rule.templateId !== null),
  );
  const createDraft = useCreateDraft(workspaceId);
  const [startError, setStartError] = useState<IDisplayError | null>(null);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [isDiscardOpen, setIsDiscardOpen] = useState(false);
  const validation = useDraftValidation({
    workspaceId,
    draft,
    items: editor.items,
    isDirty: autosave.isDirty,
    flushBeforeValidate: autosave.flushBeforeLeave,
    getSavedVersion: autosave.getSavedVersion,
    onConflict: () => {
      void autosave.loadLatestVersion();
    },
    onOutdated: () => {
      autosave.stopSaving("conflict");
    },
    onGone: () => {
      void draftQuery.refetch();
    },
  });
  useEffect(() => {
    resetValidationFromServerRef.current = validation.resetFromServer;
  }, [validation.resetFromServer]);
  const leaveGuard = useDraftLeaveGuard({
    canEdit: canManage,
    isDirty: autosave.isDirty,
    saveStatus: autosave.saveStatus,
    flushBeforeLeave: autosave.flushBeforeLeave,
  });
  const publishDraft = usePublishDraft({
    workspaceId,
    slug,
    buildPoliciesPath,
    onDialogClose: () => {
      setIsPublishOpen(false);
    },
    onReloadDraft: autosave.loadLatestVersion,
    onResetValidation: validation.notifyEdited,
  });
  const discardDraft = useDiscardDraft({
    workspaceId,
    slug,
    buildPoliciesPath,
    onDialogClose: () => {
      setIsDiscardOpen(false);
    },
    onDiscarded: setClosedDraftId,
  });

  // A failed background read keeps the rules on the screen.
  const isLoadError = draftQuery.isError && !isNoDraft && draft === undefined;

  function handleStartDraft(): void {
    setStartError(null);
    createDraft.mutate(undefined, {
      onSuccess: () => {
        void draftQuery.refetch();
      },
      onError: (error) => {
        if (isDraftExistsError(error)) {
          void draftQuery.refetch();
          return;
        }
        setStartError(mapStartDraftError(error));
      },
    });
  }

  const baseRuleKeys = new Set(baseVersionQuery.data?.rules.map((rule) => rule.ruleKey) ?? []);

  const templateKeys = new Map(templatesQuery.data?.items.map(({ id, key }) => [id, key]) ?? []);

  /** By the key that was loaded: a key that is being typed may equal a published one for a moment. */
  function isNewRule(loadedKey: string | null): boolean {
    if (loadedKey === null || draft?.basedOnVersionNo === null) {
      return true;
    }
    return baseVersionQuery.isSuccess && !baseRuleKeys.has(loadedKey);
  }

  function renderBody() {
    if (draftQuery.isPending) {
      return (
        <>
          <h1 className="text-heading-1 text-text-primary">Draft</h1>
          <Table>
            <TableBody>
              <SkeletonRows rows={6} columns={1} />
            </TableBody>
          </Table>
        </>
      );
    }

    if (isLoadError) {
      const errorCopy = defaultErrorCopy(draftQuery.error);
      return (
        <>
          <h1 className="text-heading-1 text-text-primary">Draft</h1>
          <Banner
            tone={errorCopy.tone}
            title={errorCopy.title}
            message={errorCopy.message}
            action={
              <Button
                variant="ghost"
                size="sm"
                className="-mt-6 -mr-8"
                onClick={() => {
                  void draftQuery.refetch();
                }}
              >
                Retry
              </Button>
            }
          />
        </>
      );
    }

    if (isNoDraft && draft === undefined) {
      return (
        <>
          <h1 className="text-heading-1 text-text-primary">Draft</h1>
          {startError !== null ? (
            <Banner tone={startError.tone} title={startError.title} message={startError.message} />
          ) : null}
          <EmptyState
            icon={<IconPolicies size={20} />}
            title="There is no draft"
            message={
              canManage
                ? "Start one to change the policy. The published policy stays as it is until you publish."
                : "Owners and admins can start one."
            }
            action={
              canManage ? (
                <Button
                  variant="primary"
                  disabled={createDraft.isPending}
                  onClick={handleStartDraft}
                >
                  Start draft
                </Button>
              ) : undefined
            }
          />
        </>
      );
    }

    if (draft === undefined) {
      return null;
    }

    if (autosave.saveStatus.kind === "gone") {
      return (
        <>
          <h1 className="text-heading-1 text-text-primary">{`Draft v${String(draft.versionNo)}`}</h1>
          <EmptyState
            icon={<IconPolicies size={20} />}
            title="This draft was published or discarded"
            message="Your last changes are not saved."
            action={
              <Button
                variant="primary"
                onClick={() => {
                  void navigate(buildPoliciesPath(slug));
                }}
              >
                Go to the policy
              </Button>
            }
          />
        </>
      );
    }

    const isChecking = validation.validationStatus.kind === "checking";
    const isValidated =
      !autosave.isDirty &&
      autosave.saveStatus.kind === "saved" &&
      (validation.validationStatus.kind === "valid" ||
        validation.validationStatus.kind === "valid_reloaded");
    const { items, hiddenCharBanner } = editor;

    function renderValidationBanner() {
      const status = validation.validationStatus;
      if (status.kind === "invalid") {
        const copy = formatProblemsBanner(status.problems);
        if (copy === null) {
          return null;
        }
        return (
          <Banner
            tone={copy.tone}
            title={copy.title}
            message={copy.message}
            className="whitespace-pre-line"
          />
        );
      }
      if (status.kind === "valid") {
        const copy = formatWarningsBanner(status.warnings);
        if (copy === null) {
          return null;
        }
        return (
          <Banner
            tone={copy.tone}
            title={copy.title}
            message={copy.message}
            className="whitespace-pre-line"
          />
        );
      }
      if (status.kind === "rate_limited") {
        return (
          <Banner
            tone="held"
            title="Too many requests"
            message={formatRateLimitedMessage(status.retryAfterSeconds)}
          />
        );
      }
      if (status.kind === "forbidden") {
        return (
          <Banner
            tone="blocked"
            title="Your role doesn’t allow this"
            message="Ask an owner or admin."
          />
        );
      }
      if (status.kind === "unavailable") {
        return (
          <Banner
            tone="blocked"
            title="The rules could not be checked"
            message="Try again in a moment. If it happens again, use fewer or simpler rules."
          />
        );
      }
      return null;
    }

    function renderPublishBanner() {
      const notice = publishDraft.publishNotice;
      if (notice === null) {
        return isPublishOpen && activePolicy === undefined && activePolicyQuery.isError ? (
          <Banner
            tone="blocked"
            title="The published policy could not be loaded"
            message="Nothing was published. Try again in a moment."
          />
        ) : null;
      }
      if (notice.kind === "refused") {
        return (
          <Banner
            tone="blocked"
            title="Nothing was published"
            message="Check the change note, or try again in a moment."
          />
        );
      }
      if (notice.kind === "conflict") {
        return (
          <Banner
            tone="held"
            title="Nothing was published"
            message="The draft was changed in another tab or by someone else. Validate it again before you publish."
          />
        );
      }
      if (notice.kind === "not_validated") {
        return (
          <Banner
            tone="blocked"
            title="Nothing was published"
            message="The draft needs to be validated again before you publish."
          />
        );
      }
      if (notice.kind === "forbidden") {
        return (
          <Banner
            tone="blocked"
            title="Your role doesn’t allow this"
            message="Ask an owner or admin."
          />
        );
      }
      return (
        <Banner
          tone="held"
          title="We lost the answer"
          message={`v${String(notice.versionNo)} may be published. Check the Policy page before you try again.`}
          action={
            <Button
              variant="ghost"
              size="sm"
              className="-mt-6 -mr-8"
              onClick={() => {
                void navigate(buildPoliciesPath(slug));
              }}
            >
              Open the policy
            </Button>
          }
        />
      );
    }

    function renderDiscardBanner() {
      const notice = discardDraft.discardNotice;
      if (notice === null) {
        return null;
      }
      if (notice.kind === "another_draft") {
        return (
          <Banner
            tone="held"
            title="Nothing was discarded"
            message="There is another draft now. Load it before you decide."
            action={
              <Button
                variant="ghost"
                size="sm"
                className="-mt-6 -mr-8"
                disabled={autosave.isLoadingLatest}
                onClick={() => {
                  discardDraft.clearDiscardNotice();
                  void autosave.loadLatestVersion();
                }}
              >
                Load the latest version
              </Button>
            }
          />
        );
      }
      if (notice.kind === "forbidden") {
        return (
          <Banner
            tone="blocked"
            title="Your role doesn’t allow this"
            message="Ask an owner or admin to discard the draft."
          />
        );
      }
      return (
        <Banner
          tone="blocked"
          title="Couldn’t discard the draft"
          message="Check your connection, then try again."
        />
      );
    }

    function renderSaveBanner() {
      const { saveStatus } = autosave;
      if (saveStatus.kind === "conflict") {
        return (
          <Banner
            tone="held"
            title="This draft was changed in another tab or by someone else"
            message="Your last changes are not saved. Loading the latest version drops them."
            action={
              <Button
                variant="ghost"
                size="sm"
                className="-mt-6 -mr-8"
                disabled={autosave.isLoadingLatest}
                onClick={() => {
                  void autosave.loadLatestVersion();
                }}
              >
                Load the latest version
              </Button>
            }
          />
        );
      }
      if (saveStatus.kind !== "error") {
        // A publish notice already says that the draft was loaded again.
        if (autosave.droppedEditsNotice && publishDraft.publishNotice === null) {
          return (
            <Banner
              tone="info"
              title="Loaded the latest version"
              message="Your previous unsaved edits were dropped."
            />
          );
        }
        return null;
      }
      if (saveStatus.reason === "too_large") {
        return (
          <Banner
            tone="blocked"
            title="This draft is too large to save"
            message="Shorten or remove rules."
          />
        );
      }
      if (saveStatus.reason === "forbidden") {
        return (
          <Banner
            tone="blocked"
            title="Your role doesn’t allow this"
            message="Your changes are not saved. Ask an owner or admin."
          />
        );
      }
      return (
        <Banner
          tone="blocked"
          title="Your changes are not saved"
          message="They are still on this page. Check your connection, then try again."
          action={
            <Button
              variant="ghost"
              size="sm"
              className="-mt-6 -mr-8"
              onClick={autosave.retrySave}
            >
              Retry
            </Button>
          }
        />
      );
    }

    return (
      <>
        <EditorHeader
          versionNo={draft.versionNo}
          basedOnVersionNo={draft.basedOnVersionNo}
          ruleCount={items.length}
          saveStatus={autosave.saveStatus}
          isDirty={autosave.isDirty}
          validationStatus={validation.validationStatus}
          canManage={canManage}
          isLocked={
            publishDraft.publishNotice?.kind === "lost_answer" ||
            discardDraft.discardNotice?.kind === "another_draft"
          }
          onDiscard={() => {
            discardDraft.clearDiscardNotice();
            setIsDiscardOpen(true);
          }}
          onValidate={() => {
            publishDraft.clearPublishNotice();
            void validation.validateNow();
          }}
          onPublish={() => {
            publishDraft.clearPublishNotice();
            setIsPublishOpen(true);
            if (activePolicy === undefined) {
              void activePolicyQuery.refetch();
            }
          }}
        />

        {renderDiscardBanner()}

        {renderPublishBanner()}

        {renderSaveBanner()}

        {renderValidationBanner()}

        {hiddenCharBanner !== null ? (
          <Banner
            tone="held"
            title={
              hiddenCharBanner.count === 1
                ? "This condition has 1 hidden character. Here it is printed as a code:"
                : `This condition has ${String(hiddenCharBanner.count)} hidden characters. Here it is printed as a code:`
            }
            message={hiddenCharBanner.visibleExpression}
          />
        ) : null}

        <div className="flex w-full flex-col gap-12">
          <div className="flex w-full items-center justify-between gap-12">
            <h2 className="font-mono text-label uppercase text-text-tertiary">Rules</h2>
            {canManage ? (
              <div className="flex items-center gap-8">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!editor.canAddRule}
                  onClick={() => {
                    setIsTemplatesOpen(true);
                  }}
                >
                  Rule templates
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<IconPlus size={14} />}
                  disabled={!editor.canAddRule}
                  onClick={() => {
                    validation.notifyEdited();
                    editor.addRule();
                  }}
                >
                  Add rule
                </Button>
              </div>
            ) : null}
          </div>
          {items.length === 0 ? (
            <EmptyState
              icon={<IconPolicies size={20} />}
              title="No rules yet"
              message="Start from a template or write your own rule. A policy needs at least one enabled rule."
            />
          ) : (
            <div className="flex w-full flex-col gap-12">
              {items.map(({ localId, loadedKey, rule }) => {
                const localErrors = editor.fieldErrorsByLocalId.get(localId) ?? {};
                const serverErrors = autosave.serverFieldErrorsByLocalId.get(localId) ?? {};
                const validationErrors: Record<string, string> = {};
                if (validation.validationStatus.kind === "invalid") {
                  for (const problem of validation.validationStatus.problems) {
                    if (problem.ruleKey !== rule.ruleKey) {
                      continue;
                    }
                    const targetField =
                      problem.field === "ruleKey" ||
                      problem.field === "name" ||
                      problem.field === "approvalRoute" ||
                      problem.field === "agentMessage"
                        ? problem.field
                        : "expression";
                    if (validationErrors[targetField] === undefined) {
                      validationErrors[targetField] = formatProblemWithLocation(problem);
                    }
                  }
                }
                const mergedErrors = { ...serverErrors, ...validationErrors, ...localErrors };
                const ruleWarningRaw =
                  validation.validationStatus.kind === "valid"
                    ? validation.validationStatus.warnings.find(
                        (w) => w.ruleKey === rule.ruleKey && w.code !== "approvals_not_available",
                      )
                    : undefined;
                const ruleWarning =
                  ruleWarningRaw !== undefined ? getWarningMessage(ruleWarningRaw.code) : undefined;
                return (
                  <DraftRuleRow
                    key={localId}
                    localId={localId}
                    rule={rule}
                    isOpen={editor.openLocalIds.has(localId)}
                    isNew={isNewRule(loadedKey)}
                templateKey={templateKeys.get(rule.templateId ?? "")}
                    isValidated={isValidated}
                    isChecking={isChecking}
                    warning={ruleWarning}
                    canEdit={canManage}
                    errors={mergedErrors}
                    onToggle={() => {
                      editor.toggleOpen(localId);
                    }}
                    onChange={(patch) => {
                      autosave.clearRuleServerErrors(localId);
                      publishDraft.clearPublishNotice();
                      validation.notifyEdited();
                      editor.updateRule(localId, patch);
                    }}
                    onBlurField={() => {
                      editor.markTouched(localId);
                    }}
                    onRemove={() => {
                      autosave.clearRuleServerErrors(localId);
                      publishDraft.clearPublishNotice();
                      validation.notifyEdited();
                      editor.removeRule(localId);
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>

        {canManage ? (
          <p className="text-small text-text-tertiary">
            Publish needs a checked draft and a change note. The gateway follows within a few
            seconds.
          </p>
        ) : null}

        <LeaveDraftDialog
          open={leaveGuard.showLeaveDialog}
          versionNo={draft.versionNo}
          saveStatus={autosave.saveStatus}
          onKeepEditing={leaveGuard.keepEditing}
          onLeaveWithoutSaving={leaveGuard.leaveWithoutSaving}
        />

        {isPublishOpen && activePolicy !== undefined && validation.validationStatus.kind === "valid" ? (
          <PublishDialog
            open={true}
            versionNo={draft.versionNo}
            baseVersionNo={activePolicy?.versionNo ?? null}
            diff={comparePolicyRules(
              activePolicy?.rules ?? [],
              items.map((item) => item.rule),
            )}
            warnings={validation.validationStatus.warnings}
            isPublishing={publishDraft.isPublishing}
            onClose={() => {
              setIsPublishOpen(false);
            }}
            onConfirm={(changeNote) => {
              if (validation.validationStatus.kind !== "valid") {
                return;
              }
              publishDraft.publish({
                version: validation.validationStatus.version,
                versionNo: draft.versionNo,
                changeNote,
              });
            }}
          />
        ) : null}

        {isDiscardOpen ? (
          <DiscardDialog
            open={true}
            versionNo={draft.versionNo}
            basedOnVersionNo={draft.basedOnVersionNo}
            activeVersionNo={activePolicyQuery.data?.versionNo ?? null}
            ruleCount={items.length}
            diff={
              draft.basedOnVersionNo !== null && baseVersionQuery.isSuccess
                ? comparePolicyRules(
                    baseVersionQuery.data.rules,
                    items.map((item) => item.rule),
                  )
                : null
            }
            isDiscarding={discardDraft.isDiscarding}
            onClose={() => {
              setIsDiscardOpen(false);
            }}
            onConfirm={() => {
              discardDraft.discard({
                draftId: draft.id,
                versionNo: draft.versionNo,
              });
            }}
          />
        ) : null}

        {isTemplatesOpen ? (
          <RuleTemplatesDrawer
            existingRuleKeys={
              new Set(items.map((item) => item.rule.ruleKey).filter((key) => key !== ""))
            }
            onAddRule={(rule) => {
              validation.notifyEdited();
              editor.addRuleFromTemplate(rule);
            }}
            onClose={() => {
              setIsTemplatesOpen(false);
            }}
          />
        ) : null}
      </>
    );
  }

  return (
    <WorkspacePage
      breadcrumb={{
        section: "Policies",
        current: draft !== undefined ? `Draft v${String(draft.versionNo)}` : "Draft",
      }}
    >
      <Link
        to={buildPoliciesPath(slug)}
        className="inline-flex items-center gap-6 self-start text-small-medium text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-primary"
      >
        <IconChevronLeft size={16} />
        <span>Policy</span>
      </Link>
      {renderBody()}
    </WorkspacePage>
  );
}
