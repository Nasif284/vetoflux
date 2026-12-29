import { useMutation } from "@tanstack/react-query";

export interface CredentialMutationOptions<TInput, TResult> {
  readonly mutationFn: (input: TInput) => Promise<TResult>;
  readonly onSuccess?: (result: TResult, input: TInput) => Promise<void> | void;
  readonly onError?: (error: unknown) => Promise<void> | void;
}

export interface CredentialMutationHandlers<TResult> {
  readonly onDone: (result: TResult) => void;
  readonly onFailed: (error: unknown) => void;
}

/** For a request that may carry a credential: its input is forgotten as soon as it settles. */
export function useCredentialMutation<TInput, TResult>({
  mutationFn,
  onSuccess,
  onError,
}: CredentialMutationOptions<TInput, TResult>) {
  const { mutate, reset, isPending } = useMutation({
    mutationFn,
    // Security: with the reset below, the credential leaves the mutation cache at once.
    gcTime: 0,
    onSuccess,
    onError,
  });

  function run(input: TInput, { onDone, onFailed }: CredentialMutationHandlers<TResult>): void {
    mutate(input, { onSuccess: onDone, onError: onFailed, onSettled: reset });
  }

  return { run, isPending };
}
