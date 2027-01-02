import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { useToast } from "../../../shared/ui/use-toast.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export type DiscardNoticeState =
  | { readonly kind: "another_draft" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "error" }
  | null;

export interface IUseDiscardDraftOptions {
  readonly workspaceId: string;
  readonly slug: string;
  readonly buildPoliciesPath: (slug: string) => string;
  readonly onDialogClose: () => void;
  /** Its unsaved edits no longer matter, so they must not hold the person on the page. */
  readonly onDiscarded: (draftId: string) => void;
}

export interface IDiscardDraftParams {
  readonly draftId: string;
  readonly versionNo: number;
}

type DiscardMutationResult =
  | { readonly status: "another_draft" }
  | { readonly status: "discarded"; readonly versionNo: number };

export function useDiscardDraft({
  workspaceId,
  slug,
  buildPoliciesPath,
  onDialogClose,
  onDiscarded,
}: IUseDiscardDraftOptions) {
  const policiesService = usePoliciesService();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useToast();
  const [discardNotice, setDiscardNotice] = useState<DiscardNoticeState>(null);

  const clearDiscardNotice = useCallback(() => {
    setDiscardNotice(null);
  }, []);

  const mutation = useMutation({
    retry: false,
    mutationFn: async ({ draftId, versionNo }: IDiscardDraftParams): Promise<DiscardMutationResult> => {
      const latestDraft = await policiesService.getDraft(workspaceId);
      if (latestDraft.id !== draftId) {
        return { status: "another_draft" };
      }
      await policiesService.discardDraft(workspaceId);
      return { status: "discarded", versionNo };
    },
    onSuccess: async (result, { draftId }) => {
      onDialogClose();
      if (result.status === "another_draft") {
        setDiscardNotice({ kind: "another_draft" });
        return;
      }
      setDiscardNotice(null);
      onDiscarded(draftId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: policiesQueryKeys.draft(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: policiesQueryKeys.active(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: policiesQueryKeys.versionsAll(workspaceId) }),
      ]);
      showToast({
        title: "Draft discarded.",
        message: `v${String(result.versionNo)} is closed and stays in version history.`,
      });
      void navigate(buildPoliciesPath(slug));
    },
    onError: (error) => {
      onDialogClose();
      const classified = classifyError(error);
      if (classified.kind === "api") {
        const { status } = classified.error;
        if (status === 403) {
          void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
          setDiscardNotice({ kind: "forbidden" });
          return;
        }
        if (status === 404) {
          void queryClient.invalidateQueries({ queryKey: policiesQueryKeys.draft(workspaceId) });
          return;
        }
      }
      setDiscardNotice({ kind: "error" });
    },
  });

  const discard = useCallback(
    (params: IDiscardDraftParams) => {
      mutation.mutate(params);
    },
    [mutation],
  );

  return {
    discard,
    isDiscarding: mutation.isPending,
    discardNotice,
    clearDiscardNotice,
  };
}
