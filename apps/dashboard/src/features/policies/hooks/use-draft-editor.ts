import { useCallback, useMemo, useRef, useState } from "react";
import { countHiddenCharacters, toVisibleString } from "../../tools/index.ts";
import { MAX_RULE_PRIORITY, RULE_PRIORITY_STEP } from "../constants/draft-limits.ts";
import type { IPolicyRule, IPolicyVersion } from "../interfaces/policies.interfaces.ts";
import type { TemplateDraftRule } from "../lib/fill-rule-template.ts";
import { sortRules } from "../lib/sort-rules.ts";
import {
  type IRuleFieldErrors,
  isDraftRuleLimitReached,
  validateDraftRule,
} from "../validators/draft-rule.schema.ts";

export interface IDraftRuleItem {
  readonly localId: string;
  /** The key S4 sent for this rule; null for a rule added on this page. */
  readonly loadedKey: string | null;
  readonly rule: IPolicyRule;
}

export interface IHiddenCharacterBanner {
  readonly count: number;
  readonly visibleExpression: string;
}

interface IEditorState {
  readonly draftKey: string | null;
  readonly items: readonly IDraftRuleItem[];
  readonly openLocalIds: ReadonlySet<string>;
  readonly touchedLocalIds: ReadonlySet<string>;
}

function nextRulePriority(items: readonly IDraftRuleItem[]): number {
  if (items.length === 0) {
    return RULE_PRIORITY_STEP;
  }
  const highest = Math.max(...items.map((item) => item.rule.priority));
  return Math.min(MAX_RULE_PRIORITY, highest + RULE_PRIORITY_STEP);
}

function buildInitialItems(draft: IPolicyVersion | undefined): readonly IDraftRuleItem[] {
  if (draft === undefined) {
    return [];
  }
  return sortRules(draft.rules).map((rule, index) => ({
    localId: `base-${draft.id}-${String(draft.version)}-${String(index)}-${rule.ruleKey}`,
    loadedKey: rule.ruleKey,
    rule,
  }));
}

export function useDraftEditor(draft: IPolicyVersion | undefined) {
  const nextIdRef = useRef(0);
  const allocateLocalId = useCallback((): string => {
    nextIdRef.current += 1;
    return `new-rule-${String(nextIdRef.current)}`;
  }, []);

  const draftKey = draft?.id ?? null;
  const [state, setState] = useState<IEditorState>(() => ({
    draftKey,
    items: buildInitialItems(draft),
    openLocalIds: new Set(),
    touchedLocalIds: new Set(),
  }));

  if (state.draftKey !== draftKey) {
    setState({
      draftKey,
      items: buildInitialItems(draft),
      openLocalIds: new Set(),
      touchedLocalIds: new Set(),
    });
  }

  const replaceFromServer = useCallback((serverDraft: IPolicyVersion) => {
    setState({
      draftKey: serverDraft.id,
      items: buildInitialItems(serverDraft),
      openLocalIds: new Set(),
      touchedLocalIds: new Set(),
    });
  }, []);

  const toggleOpen = useCallback((localId: string) => {
    setState((prev) => {
      const nextOpen = new Set(prev.openLocalIds);
      if (nextOpen.has(localId)) {
        nextOpen.delete(localId);
      } else {
        nextOpen.add(localId);
      }
      return { ...prev, openLocalIds: nextOpen };
    });
  }, []);

  const openRules = useCallback((localIds: readonly string[]) => {
    if (localIds.length === 0) {
      return;
    }
    setState((prev) => {
      const nextOpen = new Set(prev.openLocalIds);
      const nextTouched = new Set(prev.touchedLocalIds);
      for (const localId of localIds) {
        nextOpen.add(localId);
        nextTouched.add(localId);
      }
      return { ...prev, openLocalIds: nextOpen, touchedLocalIds: nextTouched };
    });
  }, []);

  const markTouched = useCallback((localId: string) => {
    setState((prev) => {
      if (prev.touchedLocalIds.has(localId)) {
        return prev;
      }
      const nextTouched = new Set(prev.touchedLocalIds);
      nextTouched.add(localId);
      return { ...prev, touchedLocalIds: nextTouched };
    });
  }, []);

  const addRule = useCallback(() => {
    const newLocalId = allocateLocalId();
    setState((prev) => {
      if (isDraftRuleLimitReached(prev.items.length)) {
        return prev;
      }
      const newRule: IPolicyRule = {
        ruleKey: "",
        name: "",
        description: null,
        action: "block",
        approvalRoute: null,
        agentMessage: null,
        expression: "",
        priority: nextRulePriority(prev.items),
        isEnabled: true,
        templateId: null,
      };
      const nextOpen = new Set(prev.openLocalIds);
      nextOpen.add(newLocalId);
      return {
        ...prev,
        items: [...prev.items, { localId: newLocalId, loadedKey: null, rule: newRule }],
        openLocalIds: nextOpen,
      };
    });
  }, [allocateLocalId]);

  const addRuleFromTemplate = useCallback(
    (ruleInput: TemplateDraftRule) => {
      const newLocalId = allocateLocalId();
      setState((prev) => {
        if (isDraftRuleLimitReached(prev.items.length)) {
          return prev;
        }
        const newRule: IPolicyRule = {
          ...ruleInput,
          priority: nextRulePriority(prev.items),
        };
        const nextOpen = new Set(prev.openLocalIds);
        nextOpen.add(newLocalId);
        const nextTouched = new Set(prev.touchedLocalIds);
        nextTouched.add(newLocalId);
        return {
          ...prev,
          items: [...prev.items, { localId: newLocalId, loadedKey: null, rule: newRule }],
          openLocalIds: nextOpen,
          touchedLocalIds: nextTouched,
        };
      });
    },
    [allocateLocalId],
  );

  const updateRule = useCallback((localId: string, patch: Partial<IPolicyRule>) => {
    setState((prev) => {
      const nextTouched = prev.touchedLocalIds.has(localId)
        ? prev.touchedLocalIds
        : new Set([...prev.touchedLocalIds, localId]);
      return {
        ...prev,
        touchedLocalIds: nextTouched,
        items: prev.items.map((item) => {
          if (item.localId !== localId) {
            return item;
          }
          const nextAction = patch.action ?? item.rule.action;
          const nextApprovalRoute =
            nextAction === "require_approval"
              ? patch.approvalRoute !== undefined
                ? patch.approvalRoute
                : item.rule.approvalRoute
              : null;
          return {
            ...item,
            rule: {
              ...item.rule,
              ...patch,
              approvalRoute: nextApprovalRoute,
            },
          };
        }),
      };
    });
  }, []);

  const removeRule = useCallback((localId: string) => {
    setState((prev) => {
      const nextOpen = new Set(prev.openLocalIds);
      nextOpen.delete(localId);
      const nextTouched = new Set(prev.touchedLocalIds);
      nextTouched.delete(localId);
      return {
        ...prev,
        items: prev.items.filter((item) => item.localId !== localId),
        openLocalIds: nextOpen,
        touchedLocalIds: nextTouched,
      };
    });
  }, []);

  const fieldErrorsByLocalId = useMemo(() => {
    const keyCounts = new Map<string, number>();
    for (const { rule } of state.items) {
      if (rule.ruleKey !== "") {
        keyCounts.set(rule.ruleKey, (keyCounts.get(rule.ruleKey) ?? 0) + 1);
      }
    }

    const result = new Map<string, IRuleFieldErrors>();
    for (const { localId, rule } of state.items) {
      const duplicateKey = rule.ruleKey !== "" && (keyCounts.get(rule.ruleKey) ?? 0) > 1;
      const allErrors = validateDraftRule(rule, duplicateKey);
      const hasHiddenChar = countHiddenCharacters(rule.expression) > 0;
      if (state.touchedLocalIds.has(localId)) {
        result.set(localId, allErrors);
      } else if (hasHiddenChar) {
        result.set(localId, { expression: allErrors.expression });
      } else {
        result.set(localId, {});
      }
    }
    return result;
  }, [state.items, state.touchedLocalIds]);

  const hiddenCharBanner = useMemo<IHiddenCharacterBanner | null>(() => {
    const ordered = [
      ...state.items.filter((item) => state.openLocalIds.has(item.localId)),
      ...state.items.filter((item) => !state.openLocalIds.has(item.localId)),
    ];
    for (const { rule } of ordered) {
      const count = countHiddenCharacters(rule.expression);
      if (count > 0) {
        return {
          count,
          visibleExpression: toVisibleString(rule.expression),
        };
      }
    }
    return null;
  }, [state.items, state.openLocalIds]);

  return {
    items: state.items,
    openLocalIds: state.openLocalIds,
    replaceFromServer,
    toggleOpen,
    openRules,
    markTouched,
    addRule,
    addRuleFromTemplate,
    updateRule,
    removeRule,
    fieldErrorsByLocalId,
    hiddenCharBanner,
    canAddRule: !isDraftRuleLimitReached(state.items.length),
  };
}
