import { useCallback, useEffect, useRef } from "react";
import { useBlocker } from "react-router";
import { useSession } from "../../auth/index.ts";
import type { SaveStatusState } from "../interfaces/policies.interfaces.ts";

export interface IUseDraftLeaveGuardOptions {
  readonly canEdit: boolean;
  readonly isDirty: boolean;
  readonly saveStatus: SaveStatusState;
  readonly flushBeforeLeave: () => Promise<boolean>;
}

export function useDraftLeaveGuard({
  canEdit,
  isDirty,
  saveStatus,
  flushBeforeLeave,
}: IUseDraftLeaveGuardOptions) {
  const { state: sessionState } = useSession();
  const isAuthenticated = sessionState.status === "authenticated";
  const shouldBlock =
    canEdit && isAuthenticated && saveStatus.kind !== "gone" && (isDirty || saveStatus.kind === "saving");

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      shouldBlock &&
      nextLocation.pathname !== "/sign-in" &&
      currentLocation.pathname !== nextLocation.pathname,
  );

  const isCompleteDraft =
    saveStatus.kind !== "unfinished" &&
    saveStatus.kind !== "conflict" &&
    saveStatus.kind !== "error";

  const handledBlockedKeyRef = useRef<string | null>(null);
  const flushBeforeLeaveRef = useRef(flushBeforeLeave);

  useEffect(() => {
    flushBeforeLeaveRef.current = flushBeforeLeave;
  });

  useEffect(() => {
    if (blocker.state !== "blocked") {
      handledBlockedKeyRef.current = null;
      return;
    }

    if (!isAuthenticated) {
      blocker.proceed();
      return;
    }

    const blockedKey = blocker.location.key;
    if (handledBlockedKeyRef.current === blockedKey) {
      return;
    }

    // The draft was discarded while the navigation was held, so nothing is left to save.
    if (!shouldBlock) {
      handledBlockedKeyRef.current = blockedKey;
      blocker.proceed();
      return;
    }

    if (!isCompleteDraft) {
      return;
    }
    handledBlockedKeyRef.current = blockedKey;

    void flushBeforeLeaveRef.current().then((saved) => {
      if (saved) {
        blocker.proceed();
      } else {
        blocker.reset();
      }
    });
  }, [blocker, isAuthenticated, isCompleteDraft, shouldBlock]);

  useEffect(() => {
    if (!shouldBlock) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [shouldBlock]);

  const showLeaveDialog = blocker.state === "blocked" && isAuthenticated && !isCompleteDraft;

  const keepEditing = useCallback(() => {
    if (blocker.state === "blocked") {
      blocker.reset();
    }
  }, [blocker]);

  const leaveWithoutSaving = useCallback(() => {
    if (blocker.state === "blocked") {
      blocker.proceed();
    }
  }, [blocker]);

  return {
    showLeaveDialog,
    keepEditing,
    leaveWithoutSaving,
  };
}
