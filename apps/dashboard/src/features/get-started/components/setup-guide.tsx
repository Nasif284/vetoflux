import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ErrorBanner } from "../../agents/index.ts";
import { UpstreamKinds, type IUpstreamSummary, useSyncTools } from "../../upstreams/index.ts";
import type { SetupStep } from "../constants/setup-steps.ts";
import { useFocusOnStepChange } from "../hooks/use-focus-on-step-change.ts";
import type { ISetupProgress } from "../hooks/use-setup-progress.ts";
import { firstUnfinishedStep } from "../lib/setup-progress.ts";
import { SETUP_LOAD_ERROR_COPY } from "../messages/get-started.messages.ts";
import { OpenSetupStep, type ISetupPaths } from "./open-setup-step.tsx";
import { SetupLoading } from "./setup-loading.tsx";
import { StepListCard } from "./step-list-card.tsx";

export interface ISetupGuideProps {
  readonly workspaceId: string;
  readonly progress: ISetupProgress;
  /** The step in the URL; null when it names none. */
  readonly chosenStep: SetupStep | null;
  readonly gatewayUrl: string | null;
  readonly paths: ISetupPaths;
}

export function SetupGuide({
  workspaceId,
  progress,
  chosenStep,
  gatewayUrl,
  paths,
}: ISetupGuideProps) {
  const [, setSearchParams] = useSearchParams();
  const syncTools = useSyncTools(workspaceId);
  const { status, done } = progress;
  // Kept until the list has it: its reload can be slow or fail, and the form must not come back.
  const [savedUpstream, setSavedUpstream] = useState<IUpstreamSummary | null>(null);
  if (savedUpstream !== null && progress.upstreams?.some(({ id }) => id === savedUpstream.id)) {
    setSavedUpstream(null);
  }
  const upstreams =
    savedUpstream === null ? progress.upstreams : [...(progress.upstreams ?? []), savedUpstream];
  // Once open, the step stays through reloads: it may hold a dialog with a key.
  const [hasOpened, setHasOpened] = useState(false);
  if (!hasOpened && status === "known") {
    setHasOpened(true);
  }

  const firstStep = status === "known" ? firstUnfinishedStep(done) : null;
  const step = hasOpened ? (chosenStep ?? firstStep) : null;
  const headingRef = useFocusOnStepChange(step);

  // Written into the URL, so that finishing a step never moves the person to the next one.
  useEffect(() => {
    if (chosenStep === null && firstStep !== null) {
      setSearchParams({ step: String(firstStep) }, { replace: true });
    }
  }, [chosenStep, firstStep, setSearchParams]);

  function openStep(next: SetupStep): void {
    setSearchParams({ step: String(next) });
  }

  function handleUpstreamSaved(upstream: IUpstreamSummary): void {
    setSavedUpstream(upstream);
    if (upstream.kind === UpstreamKinds.MCP_REMOTE) {
      syncTools.mutate(upstream);
    }
  }

  return (
    <>
      {status === "failed" ? (
        <ErrorBanner error={SETUP_LOAD_ERROR_COPY} onRetry={progress.retry} />
      ) : null}
      {step === null && status === "loading" ? <SetupLoading /> : null}
      {step !== null && upstreams !== undefined ? (
        <div className="flex w-full items-start gap-24">
          <StepListCard step={step} done={done} onOpenStep={openStep} />
          <OpenSetupStep
            step={step}
            workspaceId={workspaceId}
            progress={progress}
            upstreams={upstreams}
            sync={syncTools}
            gatewayUrl={gatewayUrl}
            paths={paths}
            headingRef={headingRef}
            onUpstreamSaved={handleUpstreamSaved}
            onOpenStep={openStep}
          />
        </div>
      ) : null}
    </>
  );
}
