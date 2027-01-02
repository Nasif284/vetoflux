import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { MAX_DRAFT_RULES } from "../constants/draft-limits.ts";
import type {
  IPolicyRule,
  IPolicyVersion,
  SaveStatusState,
} from "../interfaces/policies.interfaces.ts";
import { areDraftRulesEqual } from "../lib/draft-rules-equal.ts";
import { sortRules } from "../lib/sort-rules.ts";
import { isForbiddenError } from "../messages/policies.messages.ts";
import {
  hasRuleErrors,
  type IRuleFieldErrors,
  validateDraftRule,
} from "../validators/draft-rule.schema.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import type { IDraftRuleItem } from "./use-draft-editor.ts";
import { usePoliciesService } from "./use-policies-service.ts";

const AUTOSAVE_DEBOUNCE_MS = 1000;
const RULE_DETAIL_FIELD_PATTERN =
  /^rules\.(\d+)\.(ruleKey|name|expression|approvalRoute|agentMessage)$/;

interface ILastSavedSnapshot {
  readonly id: string;
  readonly version: number;
  readonly rules: readonly IPolicyRule[];
}

function findFirstUnfinishedRuleKey(items: readonly IDraftRuleItem[]): string | null {
  const keyCounts = new Map<string, number>();
  for (const { rule } of items) {
    if (rule.ruleKey !== "") {
      keyCounts.set(rule.ruleKey, (keyCounts.get(rule.ruleKey) ?? 0) + 1);
    }
  }
  for (const { rule } of items) {
    const duplicateKey = rule.ruleKey !== "" && (keyCounts.get(rule.ruleKey) ?? 0) > 1;
    if (hasRuleErrors(validateDraftRule(rule, duplicateKey))) {
      return rule.ruleKey === "" ? "new rule" : rule.ruleKey;
    }
  }
  return null;
}

function mapServerDetailMessage(field: keyof IRuleFieldErrors, rule: string): string {
  if (rule === "duplicate_key") {
    return "Another rule has this key.";
  }
  if (field === "ruleKey") {
    return "Use only small letters, numbers and dashes.";
  }
  if (field === "name") {
    return "Enter a valid name (1 to 100 characters).";
  }
  if (field === "expression") {
    return "Enter a valid condition (up to 4,096 bytes).";
  }
  if (field === "approvalRoute") {
    return "Enter a valid approval route.";
  }
  return "Message must be at most 500 characters.";
}

function mapServerDetailsToLocalErrors(
  details: readonly { readonly field: string; readonly rule: string }[],
  sentLocalIds: readonly string[],
): Map<string, IRuleFieldErrors> {
  const mapped = new Map<string, IRuleFieldErrors>();
  for (const detail of details) {
    const match = RULE_DETAIL_FIELD_PATTERN.exec(detail.field);
    if (match === null) {
      continue;
    }
    const index = Number(match[1]);
    const fieldName = match[2] as keyof IRuleFieldErrors;
    const localId = sentLocalIds[index];
    if (localId === undefined) {
      continue;
    }
    const existing = mapped.get(localId) ?? {};
    if (existing[fieldName] === undefined) {
      mapped.set(localId, {
        ...existing,
        [fieldName]: mapServerDetailMessage(fieldName, detail.rule),
      });
    }
  }
  return mapped;
}

function toSnapshot(draft: IPolicyVersion | undefined): ILastSavedSnapshot | null {
  if (draft === undefined) {
    return null;
  }
  return {
    id: draft.id,
    version: draft.version,
    rules: sortRules(draft.rules),
  };
}

export interface IUseDraftAutosaveOptions {
  readonly workspaceId: string;
  readonly draft: IPolicyVersion | undefined;
  readonly items: readonly IDraftRuleItem[];
  readonly canEdit: boolean;
  readonly onOpenRules?: (localIds: readonly string[]) => void;
  readonly onReplaceFromServer?: (serverDraft: IPolicyVersion) => void;
}

export function useDraftAutosave({
  workspaceId,
  draft,
  items,
  canEdit,
  onOpenRules,
  onReplaceFromServer,
}: IUseDraftAutosaveOptions) {
  const policiesService = usePoliciesService();
  const queryClient = useQueryClient();

  const [lastSaved, setLastSaved] = useState<ILastSavedSnapshot | null>(() => toSnapshot(draft));
  const [saveStatus, setSaveStatus] = useState<SaveStatusState>({ kind: "saved" });
  const [droppedEditsNotice, setDroppedEditsNotice] = useState(false);
  const [isLoadingLatest, setIsLoadingLatest] = useState(false);
  const [serverFieldErrorsByLocalId, setServerFieldErrorsByLocalId] = useState<
    ReadonlyMap<string, IRuleFieldErrors>
  >(() => new Map());

  const draftId = draft?.id ?? null;
  const lastSavedId = lastSaved?.id ?? null;
  if (draftId !== lastSavedId) {
    setLastSaved(toSnapshot(draft));
    setSaveStatus({ kind: "saved" });
    setDroppedEditsNotice(false);
    setServerFieldErrorsByLocalId(new Map());
  }

  const lastSavedRef = useRef<ILastSavedSnapshot | null>(lastSaved);
  const itemsRef = useRef(items);
  const canEditRef = useRef(canEdit);
  const onOpenRulesRef = useRef(onOpenRules);
  const onReplaceFromServerRef = useRef(onReplaceFromServer);
  const saveStatusRef = useRef(saveStatus);
  const inFlightPromiseRef = useRef<Promise<boolean> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    lastSavedRef.current = lastSaved;
    itemsRef.current = items;
    canEditRef.current = canEdit;
    onOpenRulesRef.current = onOpenRules;
    onReplaceFromServerRef.current = onReplaceFromServer;
    saveStatusRef.current = saveStatus;
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearRuleServerErrors = useCallback((localId: string) => {
    setServerFieldErrorsByLocalId((prev) => {
      if (!prev.has(localId)) {
        return prev;
      }
      const next = new Map(prev);
      next.delete(localId);
      return next;
    });
  }, []);

  const isUnmounted = useCallback(() => !isMountedRef.current, []);
  const flushSaveRef = useRef<(isLostAnswerRetry?: boolean) => Promise<boolean>>(() =>
    Promise.resolve(false),
  );

  const flushSave = useCallback(
    async (isLostAnswerRetry = false): Promise<boolean> => {
      clearTimer();
      const baseline = lastSavedRef.current;
      if (isUnmounted() || !canEditRef.current || baseline === null) {
        return false;
      }
      if (inFlightPromiseRef.current !== null) {
        return inFlightPromiseRef.current;
      }

      const currentItems = itemsRef.current;
      if (currentItems.length > MAX_DRAFT_RULES) {
        setSaveStatus({ kind: "error", reason: "too_large" });
        return false;
      }

      const unfinishedKey = findFirstUnfinishedRuleKey(currentItems);
      if (unfinishedKey !== null) {
        setSaveStatus({ kind: "unfinished", ruleKey: unfinishedKey });
        return false;
      }

      const currentRules = currentItems.map((item) => item.rule);
      if (areDraftRulesEqual(currentRules, baseline.rules)) {
        setSaveStatus({ kind: "saved" });
        return true;
      }

      const sentLocalIds = currentItems.map((item) => item.localId);
      setSaveStatus({ kind: "saving" });
      setDroppedEditsNotice(false);
      setServerFieldErrorsByLocalId(new Map());

      const run = async (): Promise<boolean> => {
        const applyServerDraftAndContinue = async (
          serverDraft: IPolicyVersion,
        ): Promise<boolean> => {
          if (serverDraft.id !== baseline.id) {
            setSaveStatus({ kind: "conflict" });
            return false;
          }
          const nextBaseline: ILastSavedSnapshot = {
            id: serverDraft.id,
            version: serverDraft.version,
            rules: sortRules(serverDraft.rules),
          };
          lastSavedRef.current = nextBaseline;
          setLastSaved(nextBaseline);
          queryClient.setQueryData(policiesQueryKeys.draft(workspaceId), serverDraft);

          const latestItems = itemsRef.current;
          const latestRules = latestItems.map((item) => item.rule);
          if (areDraftRulesEqual(latestRules, nextBaseline.rules)) {
            setSaveStatus({ kind: "saved" });
            return true;
          }
          const nextUnfinished = findFirstUnfinishedRuleKey(latestItems);
          if (nextUnfinished !== null) {
            setSaveStatus({ kind: "unfinished", ruleKey: nextUnfinished });
            return false;
          }
          return flushSaveRef.current(false);
        };

        try {
          const updatedDraft = await policiesService.updateDraft(workspaceId, {
            version: baseline.version,
            rules: currentRules,
          });
          if (isUnmounted()) {
            return false;
          }
          inFlightPromiseRef.current = null;
          return await applyServerDraftAndContinue(updatedDraft);
        } catch (error) {
          if (isUnmounted()) {
            return false;
          }
          inFlightPromiseRef.current = null;

          const classified = classifyError(error);
          if (classified.kind === "network") {
            try {
              const recovered = await policiesService.getDraft(workspaceId);
              if (isUnmounted()) {
                return false;
              }
              if (recovered.id === baseline.id && recovered.version === baseline.version) {
                if (!isLostAnswerRetry) {
                  return await flushSaveRef.current(true);
                }
                setSaveStatus({ kind: "error", reason: "network" });
                return false;
              }
              if (
                recovered.id === baseline.id &&
                recovered.version === baseline.version + 1 &&
                areDraftRulesEqual(recovered.rules, currentRules)
              ) {
                return await applyServerDraftAndContinue(recovered);
              }
              setSaveStatus({ kind: "conflict" });
              return false;
            } catch (recoveryError) {
              if (isUnmounted()) {
                return false;
              }
              const recoveryClassified = classifyError(recoveryError);
              if (recoveryClassified.kind === "api" && recoveryClassified.error.status === 404) {
                setSaveStatus({ kind: "gone" });
                return false;
              }
              setSaveStatus({ kind: "error", reason: "network" });
              return false;
            }
          }

          if (classified.kind === "api") {
            const { status, code, details } = classified.error;
            if (status === 413 || code === "VF_PAYLOAD_TOO_LARGE") {
              setSaveStatus({ kind: "error", reason: "too_large" });
              return false;
            }
            if (isForbiddenError(error)) {
              setSaveStatus({ kind: "error", reason: "forbidden" });
              void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
              void queryClient.invalidateQueries({
                queryKey: workspacesQueryKeys.workspace(workspaceId),
              });
              return false;
            }
            if (status === 409) {
              setSaveStatus({ kind: "conflict" });
              return false;
            }
            if (status === 404) {
              setSaveStatus({ kind: "gone" });
              return false;
            }
            if ((status === 400 || status === 422) && details.length > 0) {
              const mappedErrors = mapServerDetailsToLocalErrors(details, sentLocalIds);
              setServerFieldErrorsByLocalId(mappedErrors);
              if (mappedErrors.size > 0) {
                onOpenRulesRef.current?.([...mappedErrors.keys()]);
              }
              setSaveStatus({ kind: "error", reason: "unknown" });
              return false;
            }
          }

          setSaveStatus({ kind: "error", reason: "unknown" });
          return false;
        }
      };

      const promise = run();
      inFlightPromiseRef.current = promise;
      return promise;
    },
    [clearTimer, isUnmounted, policiesService, queryClient, workspaceId],
  );

  useEffect(() => {
    flushSaveRef.current = flushSave;
  });

  useEffect(() => {
    if (!canEdit || lastSaved === null) {
      clearTimer();
      return;
    }

    const currentStatus = saveStatusRef.current;
    if (
      currentStatus.kind === "conflict" ||
      currentStatus.kind === "gone" ||
      (currentStatus.kind === "error" && currentStatus.reason === "forbidden")
    ) {
      clearTimer();
      return;
    }

    const currentRules = items.map((item) => item.rule);
    if (areDraftRulesEqual(currentRules, lastSaved.rules)) {
      clearTimer();
      if (inFlightPromiseRef.current === null) {
        setSaveStatus({ kind: "saved" });
      }
      return;
    }

    const unfinishedKey = findFirstUnfinishedRuleKey(items);
    if (unfinishedKey !== null) {
      clearTimer();
      if (inFlightPromiseRef.current === null) {
        setSaveStatus({ kind: "unfinished", ruleKey: unfinishedKey });
      }
      return;
    }

    if (inFlightPromiseRef.current !== null) {
      return;
    }

    clearTimer();
    timerRef.current = setTimeout(() => {
      void flushSaveRef.current(false);
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [canEdit, clearTimer, items, lastSaved]);

  const retrySave = useCallback(() => {
    void flushSaveRef.current(false);
  }, []);

  const flushBeforeLeave = useCallback(async (): Promise<boolean> => {
    clearTimer();
    if (inFlightPromiseRef.current !== null) {
      await inFlightPromiseRef.current;
    }
    return flushSaveRef.current(false);
  }, [clearTimer]);

  const loadLatestVersion = useCallback(async (): Promise<void> => {
    clearTimer();
    setIsLoadingLatest(true);
    try {
      const latestDraft = await policiesService.getDraft(workspaceId);
      if (isUnmounted()) {
        return;
      }
      const nextBaseline: ILastSavedSnapshot = {
        id: latestDraft.id,
        version: latestDraft.version,
        rules: sortRules(latestDraft.rules),
      };
      lastSavedRef.current = nextBaseline;
      setLastSaved(nextBaseline);
      setSaveStatus({ kind: "saved" });
      setDroppedEditsNotice(true);
      setServerFieldErrorsByLocalId(new Map());
      queryClient.setQueryData(policiesQueryKeys.draft(workspaceId), latestDraft);
      onReplaceFromServerRef.current?.(latestDraft);
    } catch (error) {
      if (isUnmounted()) {
        return;
      }
      const classified = classifyError(error);
      if (classified.kind === "api" && classified.error.status === 404) {
        setSaveStatus({ kind: "gone" });
        return;
      }
      setSaveStatus({ kind: "error", reason: "network" });
    } finally {
      if (!isUnmounted()) {
        setIsLoadingLatest(false);
      }
    }
  }, [clearTimer, isUnmounted, policiesService, queryClient, workspaceId]);

  const getSavedVersion = useCallback((): number | null => {
    return lastSavedRef.current?.version ?? null;
  }, []);

  /** Another read showed that this draft was replaced or closed, so a save can't succeed. */
  const stopSaving = useCallback(
    (kind: "conflict" | "gone") => {
      clearTimer();
      setSaveStatus({ kind });
    },
    [clearTimer],
  );

  const isDirty =
    lastSaved !== null &&
    !areDraftRulesEqual(
      items.map((item) => item.rule),
      lastSaved.rules,
    );

  return {
    saveStatus,
    isDirty,
    droppedEditsNotice: droppedEditsNotice && !isDirty,
    isLoadingLatest,
    serverFieldErrorsByLocalId,
    clearRuleServerErrors,
    retrySave,
    flushBeforeLeave,
    loadLatestVersion,
    getSavedVersion,
    stopSaving,
  };
}
