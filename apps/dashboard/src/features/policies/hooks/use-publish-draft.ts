import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { useToast } from "../../../shared/ui/use-toast.ts";
import { workspacesQueryKeys } from "../../workspaces/index.ts";
import { policiesQueryKeys } from "./query-keys.ts";
import { usePoliciesService } from "./use-policies-service.ts";

export type PublishNoticeState =
  | { readonly kind: "conflict" }
  | { readonly kind: "not_validated" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "refused" }
  | { readonly kind: "lost_answer"; readonly versionNo: number }
  | null;

export interface IUsePublishDraftOptions {
  readonly workspaceId: string;
  readonly slug: string;
  readonly buildPoliciesPath: (slug: string) => string;
  readonly onDialogClose: () => void;
  readonly onReloadDraft: () => Promise<void>;
  readonly onResetValidation: () => void;
}

export interface IPublishDraftParams {
  readonly version: number;
  readonly versionNo: number;
  readonly changeNote: string;
}

export function usePublishDraft({
  workspaceId,
  slug,
  buildPoliciesPath,
  onDialogClose,
  onReloadDraft,
  onResetValidation,
}: IUsePublishDraftOptions) {
  const policiesService = usePoliciesService();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useToast();
  const [publishNotice, setPublishNotice] = useState<PublishNoticeState>(null);

  const clearPublishNotice = useCallback(() => {
    setPublishNotice(null);
  }, []);

  const finishPublished = useCallback(
    async (versionNo: number) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: policiesQueryKeys.active(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: policiesQueryKeys.draft(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: policiesQueryKeys.versionsAll(workspaceId) }),
      ]);
      showToast({
        title: `Policy v${String(versionNo)} published.`,
        message: "The gateway follows within a few seconds.",
      });
      void navigate(buildPoliciesPath(slug));
    },
    [buildPoliciesPath, navigate, queryClient, showToast, slug, workspaceId],
  );

  const mutation = useMutation({
    retry: false,
    mutationFn: ({ version, changeNote }: IPublishDraftParams) =>
      policiesService.publishDraft(workspaceId, { version, changeNote }),
    onSuccess: (published) => {
      setPublishNotice(null);
      onDialogClose();
      void finishPublished(published.versionNo);
    },
    onError: async (error, variables) => {
      onDialogClose();
      const classified = classifyError(error);

      if (classified.kind === "api") {
        const { status } = classified.error;
        if (status === 409 || status === 422) {
          onResetValidation();
          await onReloadDraft();
          setPublishNotice({ kind: status === 409 ? "conflict" : "not_validated" });
          return;
        }
        if (status === 403) {
          void queryClient.invalidateQueries({ queryKey: workspacesQueryKeys.me });
          setPublishNotice({ kind: "forbidden" });
          return;
        }
        if (status === 404) {
          void queryClient.invalidateQueries({ queryKey: policiesQueryKeys.draft(workspaceId) });
          return;
        }
        if (status < 500) {
          setPublishNotice({ kind: "refused" });
          return;
        }
      }

      // Lost answer (network, timeout, or 5xx): never resend automatically; check active policy once.
      try {
        const active = await policiesService.getActivePolicy(workspaceId);
        queryClient.setQueryData(policiesQueryKeys.active(workspaceId), active);
        if (active.versionNo === variables.versionNo) {
          await finishPublished(active.versionNo);
          return;
        }
      } catch {
        // Fall through to lost-answer banner when the check fails or returns 404.
      }

      setPublishNotice({ kind: "lost_answer", versionNo: variables.versionNo });
    },
  });

  return {
    publish: mutation.mutate,
    isPublishing: mutation.isPending,
    publishNotice,
    clearPublishNotice,
  };
}
