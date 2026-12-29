import { useQueryClient } from "@tanstack/react-query";
import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import type {
  IUpstreamAuthInput,
  IUpstreamDetail,
  IUpstreamSummary,
} from "../interfaces/upstreams.interfaces.ts";
import {
  rotationTarget,
  RotationTargetChangedError,
  RotationTargetUnknownError,
} from "../lib/rotation-target.ts";
import { upstreamsQueryKeys } from "./query-keys.ts";
import { useCredentialMutation } from "./use-credential-mutation.ts";
import { useRefreshUpstreams } from "./use-refresh-upstreams.ts";
import { useUpstreamsService } from "./use-upstreams-service.ts";

export interface IRotateCredentialInput {
  readonly auth: IUpstreamAuthInput;
  /** The upstream as the person saw it when they pressed the button. */
  readonly shown: IUpstreamSummary;
}

export function useRotateUpstreamCredential(workspaceId: string, upstreamId: string) {
  const queryClient = useQueryClient();
  const upstreamsService = useUpstreamsService();
  const { refreshUpstream, refreshAfterFailure } = useRefreshUpstreams(workspaceId);

  async function readCurrent(): Promise<IUpstreamDetail> {
    try {
      // Security: not through the query, which joins a reload that is paused or began too early.
      const current = await upstreamsService.getUpstream(workspaceId, upstreamId);
      queryClient.setQueryData(upstreamsQueryKeys.upstream(workspaceId, upstreamId), current);
      return current;
    } catch (error) {
      throw isLostAnswer(error) ? new RotationTargetUnknownError() : error;
    }
  }

  return useCredentialMutation({
    mutationFn: async ({ auth, shown }: IRotateCredentialInput) => {
      // Security: a page left open may show an old address, and the API does not compare versions.
      if (rotationTarget(await readCurrent()) !== rotationTarget(shown)) {
        throw new RotationTargetChangedError();
      }
      return upstreamsService.rotateCredential(workspaceId, upstreamId, auth);
    },
    onSuccess: () => refreshUpstream(upstreamId),
    onError: (error) => refreshAfterFailure(error, upstreamId),
  });
}
