import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import type { IPolicyVersion, ValidationStatusState } from "../interfaces/policies.interfaces.ts";
import { mapValidationDetailsToProblems } from "../lib/validation-copy.ts";
import { isForbiddenError } from "../messages/policies.messages.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import type { IDraftRuleItem } from "./use-draft-editor.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export interface IUseDraftValidationOptions {
  readonly workspaceId: string;
  readonly draft: IPolicyVersion | undefined;
  readonly items: readonly IDraftRuleItem[];
  readonly isDirty: boolean;
  readonly flushBeforeValidate: () => Promise<boolean>;
  readonly getSavedVersion: () => number | null;
  readonly onConflict?: () => void;
  /** S4 checked another edit than the one on the screen. */
  readonly onOutdated?: () => void;
  readonly onGone?: () => void;
}

export function useDraftValidation({
  workspaceId,
  draft,
  items,
  isDirty,
  flushBeforeValidate,
  getSavedVersion,
  onConflict,
  onOutdated,
  onGone,
}: IUseDraftValidationOptions) {
  const policiesService = usePoliciesService();
  const queryClient = useQueryClient();

  const [validationStatus, setValidationStatus] = useState<ValidationStatusState>({
    kind: "unchecked",
  });

  const initializedDraftIdRef = useRef<string | null>(null);
  const editEpochRef = useRef(0);
  const isDirtyRef = useRef(isDirty);
  const draftVersionNoRef = useRef<number | null>(draft?.versionNo ?? null);
  const itemsRef = useRef(items);

  useEffect(() => {
    isDirtyRef.current = isDirty;
    draftVersionNoRef.current = draft?.versionNo ?? null;
    itemsRef.current = items;
  }, [draft?.versionNo, isDirty, items]);

  const unmountedRef = useRef(false);
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);
  const isUnmounted = useCallback(() => unmountedRef.current, []);

  useEffect(() => {
    if (draft === undefined) {
      initializedDraftIdRef.current = null;
      return;
    }
    if (initializedDraftIdRef.current === draft.id) {
      return;
    }
    initializedDraftIdRef.current = draft.id;
    editEpochRef.current += 1;
    setValidationStatus(
      draft.validatedAt !== null
        ? { kind: "valid_reloaded", validatedAt: draft.validatedAt }
        : { kind: "unchecked" },
    );
  }, [draft]);

  const notifyEdited = useCallback(() => {
    editEpochRef.current += 1;
    setValidationStatus({ kind: "unchecked" });
  }, []);

  const resetFromServer = useCallback((serverDraft: IPolicyVersion) => {
    initializedDraftIdRef.current = serverDraft.id;
    editEpochRef.current += 1;
    setValidationStatus(
      serverDraft.validatedAt !== null
        ? { kind: "valid_reloaded", validatedAt: serverDraft.validatedAt }
        : { kind: "unchecked" },
    );
  }, []);

  const validateNow = useCallback(async (): Promise<void> => {
    if (draft === undefined) {
      return;
    }
    const epochAtClick = editEpochRef.current;
    const saved = await flushBeforeValidate();
    if (!saved || isUnmounted() || editEpochRef.current !== epochAtClick) {
      return;
    }

    const expectedVersionNo = draftVersionNoRef.current;
    const expectedVersion = getSavedVersion();
    if (expectedVersionNo === null || expectedVersion === null) {
      return;
    }

    setValidationStatus({ kind: "checking" });

    try {
      const result = await policiesService.validateDraft(workspaceId);
      if (isUnmounted() || editEpochRef.current !== epochAtClick) {
        return;
      }
      if (
        isDirtyRef.current ||
        draftVersionNoRef.current !== result.versionNo ||
        getSavedVersion() !== result.version ||
        result.versionNo !== expectedVersionNo ||
        result.version !== expectedVersion
      ) {
        setValidationStatus({ kind: "unchecked" });
        onOutdated?.();
        return;
      }

      queryClient.setQueryData<IPolicyVersion | undefined>(
        policiesQueryKeys.draft(workspaceId),
        (prev) => (prev !== undefined ? { ...prev, validatedAt: result.validatedAt } : prev),
      );

      setValidationStatus({
        kind: "valid",
        version: result.version,
        validatedAt: result.validatedAt,
        warnings: result.warnings,
      });
    } catch (error) {
      if (isUnmounted() || editEpochRef.current !== epochAtClick) {
        return;
      }
      // Every answer below ends the check, so the page never stays on "Checking...".
      setValidationStatus({ kind: "unchecked" });

      const classified = classifyError(error);
      if (isForbiddenError(error)) {
        void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
        void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.workspace(workspaceId) });
        setValidationStatus({ kind: "forbidden" });
        return;
      }
      if (classified.kind === "api") {
        if (classified.error.status === 404) {
          onGone?.();
          return;
        }
        if (classified.error.status === 409) {
          onConflict?.();
          return;
        }
        if (classified.error.status === 422 || classified.error.code === "VF_RULE_INVALID") {
          const problems = mapValidationDetailsToProblems(
            classified.error.details,
            itemsRef.current,
          );
          setValidationStatus({ kind: "invalid", problems });
          return;
        }
        if (classified.error.status === 429 || classified.error.code === "VF_RATE_LIMITED") {
          setValidationStatus({
            kind: "rate_limited",
            retryAfterSeconds: classified.error.retryAfterSeconds,
          });
          return;
        }
      }

      setValidationStatus({ kind: "unavailable" });
    }
  }, [
    draft,
    flushBeforeValidate,
    getSavedVersion,
    isUnmounted,
    onConflict,
    onOutdated,
    onGone,
    policiesService,
    queryClient,
    workspaceId,
  ]);

  return {
    validationStatus,
    notifyEdited,
    resetFromServer,
    validateNow,
  };
}
