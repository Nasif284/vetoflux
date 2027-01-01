import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePoliciesService } from "./use-policies-service.ts";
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
}

export function useDraftAutosave({
  workspaceId,
  draft,
  items,
  canEdit,
  onOpenRules,
}: IUseDraftAutosaveOptions) {
  const policiesService = usePoliciesService();
  const queryClient = useQueryClient();

  const [lastSaved, setLastSaved] = useState<ILastSavedSnapshot | null>(() => toSnapshot(draft));
  const [saveStatus, setSaveStatus] = useState<SaveStatusState>({ kind: "saved" });
  const [serverFieldErrorsByLocalId, setServerFieldErrorsByLocalId] = useState<
    ReadonlyMap<string, IRuleFieldErrors>
  >(() => new Map());

  const draftId = draft?.id ?? null;
  const lastSavedId = lastSaved?.id ?? null;
  if (draftId !== lastSavedId) {
    setLastSaved(toSnapshot(draft));
    setSaveStatus({ kind: "saved" });
    setServerFieldErrorsByLocalId(new Map());
  }

  const lastSavedRef = useRef<ILastSavedSnapshot | null>(lastSaved);
  const itemsRef = useRef(items);
  const canEditRef = useRef(canEdit);
  const onOpenRulesRef = useRef(onOpenRules);
  const saveStatusRef = useRef(saveStatus);
  const inFlightRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    lastSavedRef.current = lastSaved;
    itemsRef.current = items;
    canEditRef.current = canEdit;
    onOpenRulesRef.current = onOpenRules;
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

  const flushSaveRef = useRef<(isLostAnswerRetry?: boolean) => Promise<void>>(async () => {});

  const isUnmounted = useCallback(() => !isMountedRef.current, []);

  const flushSave = useCallback(
    async (isLostAnswerRetry = false): Promise<void> => {
      clearTimer();
      const baseline = lastSavedRef.current;
      if (isUnmounted() || !canEditRef.current || baseline === null || inFlightRef.current) {
        return;
      }

      const currentItems = itemsRef.current;
      if (currentItems.length > MAX_DRAFT_RULES) {
        setSaveStatus({ kind: "error", reason: "too_large" });
        return;
      }

      const unfinishedKey = findFirstUnfinishedRuleKey(currentItems);
      if (unfinishedKey !== null) {
        setSaveStatus({ kind: "unfinished", ruleKey: unfinishedKey });
        return;
      }

      const currentRules = currentItems.map((item) => item.rule);
      if (areDraftRulesEqual(currentRules, baseline.rules)) {
        setSaveStatus({ kind: "saved" });
        return;
      }

      const sentLocalIds = currentItems.map((item) => item.localId);
      inFlightRef.current = true;
      setSaveStatus({ kind: "saving" });
      setServerFieldErrorsByLocalId(new Map());

      const applyServerDraftAndContinue = (serverDraft: IPolicyVersion) => {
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
          return;
        }
        const nextUnfinished = findFirstUnfinishedRuleKey(latestItems);
        if (nextUnfinished !== null) {
          setSaveStatus({ kind: "unfinished", ruleKey: nextUnfinished });
          return;
        }
        void flushSaveRef.current(false);
      };

      try {
        const updatedDraft = await policiesService.updateDraft(workspaceId, {
          version: baseline.version,
          rules: currentRules,
        });
        if (isUnmounted()) {
          return;
        }
        inFlightRef.current = false;
        applyServerDraftAndContinue(updatedDraft);
      } catch (error) {
        if (isUnmounted()) {
          return;
        }
        inFlightRef.current = false;

        const classified = classifyError(error);
        if (classified.kind === "network") {
          try {
            const recovered = await policiesService.getDraft(workspaceId);
            if (isUnmounted()) {
              return;
            }
            if (recovered.id === baseline.id && recovered.version === baseline.version) {
              if (!isLostAnswerRetry) {
                void flushSaveRef.current(true);
                return;
              }
              setSaveStatus({ kind: "error", reason: "network" });
              return;
            }
            if (
              recovered.id === baseline.id &&
              recovered.version === baseline.version + 1 &&
              areDraftRulesEqual(recovered.rules, currentRules)
            ) {
              applyServerDraftAndContinue(recovered);
              return;
            }
            setSaveStatus({ kind: "conflict" });
            return;
          } catch (recoveryError) {
            if (isUnmounted()) {
              return;
            }
            const recoveryClassified = classifyError(recoveryError);
            if (recoveryClassified.kind === "api" && recoveryClassified.error.status === 404) {
              setSaveStatus({ kind: "gone" });
              return;
            }
            setSaveStatus({ kind: "error", reason: "network" });
            return;
          }
        }

        if (classified.kind === "api") {
          const { status, code, details } = classified.error;
          if (status === 413 || code === "VF_PAYLOAD_TOO_LARGE") {
            setSaveStatus({ kind: "error", reason: "too_large" });
            return;
          }
          if (isForbiddenError(error)) {
            setSaveStatus({ kind: "error", reason: "forbidden" });
            void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
            void queryClient.invalidateQueries({
              queryKey: workspacesQueryKeys.workspace(workspaceId),
            });
            return;
          }
          if (status === 409) {
            setSaveStatus({ kind: "conflict" });
            return;
          }
          if (status === 404) {
            setSaveStatus({ kind: "gone" });
            return;
          }
          if ((status === 400 || status === 422) && details.length > 0) {
            const mappedErrors = mapServerDetailsToLocalErrors(details, sentLocalIds);
            setServerFieldErrorsByLocalId(mappedErrors);
            if (mappedErrors.size > 0) {
              onOpenRulesRef.current?.([...mappedErrors.keys()]);
            }
            setSaveStatus({ kind: "error", reason: "unknown" });
            return;
          }
        }

        setSaveStatus({ kind: "error", reason: "unknown" });
      }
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
      if (!inFlightRef.current) {
        setSaveStatus({ kind: "saved" });
      }
      return;
    }

    const unfinishedKey = findFirstUnfinishedRuleKey(items);
    if (unfinishedKey !== null) {
      clearTimer();
      if (!inFlightRef.current) {
        setSaveStatus({ kind: "unfinished", ruleKey: unfinishedKey });
      }
      return;
    }

    if (inFlightRef.current) {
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

  const isDirty =
    lastSaved !== null &&
    !areDraftRulesEqual(
      items.map((item) => item.rule),
      lastSaved.rules,
    );

  return {
    saveStatus,
    isDirty,
    serverFieldErrorsByLocalId,
    clearRuleServerErrors,
    retrySave,
  };
}
