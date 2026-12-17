import type { OrchestrationV2ProjectedTurnItem, RunId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { HistoryIcon, PencilIcon, ScissorsIcon } from "lucide-react";
import { use } from "react";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import type { ChatMessage } from "../../types";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  type TimelineRowSharedState,
} from "./timelineRowContext";

/**
 * Whether the conversation can be cut at this row: a finished step the agent took in one of this
 * thread's own turns. A fork's inherited rows belong to the thread they came from, a subagent's
 * rows to its own conversation, and T3 Code's own notices to neither.
 */
function canRewindToStep(projectedItem: OrchestrationV2ProjectedTurnItem): boolean {
  const { item } = projectedItem;
  return (
    projectedItem.visibility === "local" &&
    item.runId !== null &&
    item.providerThreadId !== null &&
    item.parentItemId === null &&
    item.type !== "user_message" &&
    item.status !== "pending" &&
    item.status !== "running" &&
    item.status !== "waiting"
  );
}

export type StepRewindAvailability =
  | { readonly kind: "enabled" }
  | { readonly kind: "offline"; readonly start: (() => void) | null }
  | { readonly kind: "unsupported"; readonly agent: string };

/**
 * Whether the step actions of run `runId` can run: the agent that ran it (which can be another
 * than the current one) must rewind into turns, and the environment must be connected. Null
 * hides them; otherwise they show, disabled with the reason when they cannot run.
 */
export function stepRewindAvailability(
  ctx: Pick<
    TimelineRowSharedState,
    "runs" | "stepRewindInstanceIds" | "onRewindToStep" | "stepRewindUnavailable"
  >,
  runId: RunId,
): StepRewindAvailability | null {
  const run = ctx.runs.find((candidate) => candidate.id === runId);
  if (run === undefined) return null;
  if (ctx.onRewindToStep !== undefined && ctx.stepRewindInstanceIds.has(run.providerInstanceId))
    return { kind: "enabled" };
  const unavailable = ctx.stepRewindUnavailable;
  if (unavailable === undefined) return null;
  if (unavailable.offline !== null) return { kind: "offline", start: unavailable.offline.start };
  return {
    kind: "unsupported",
    agent: unavailable.agentNames.get(run.providerInstanceId) ?? run.providerInstanceId,
  };
}

function useUnavailableReason(availability: StepRewindAvailability | null) {
  const gt = useGT();
  if (availability === null || availability.kind === "enabled") return null;
  return availability.kind === "offline"
    ? gt`Start the sandbox to use this`
    : gt`Not supported by ${{ agent: availability.agent }}`;
}

/** A disabled step action explains itself on click; offline, the click starts the sandbox. */
function explainUnavailable(availability: StepRewindAvailability, reason: string) {
  if (availability.kind === "offline" && availability.start !== null) availability.start();
  else toastManager.add({ type: "info", title: reason });
}

/**
 * "Edit from here" on a message sent into a running turn (a steer): the turn goes back to just
 * before it and the message returns to the composer, as for a message that started a turn.
 */
export function SteerRewindButton({
  message,
  projectedItem,
}: {
  readonly message: ChatMessage;
  readonly projectedItem: OrchestrationV2ProjectedTurnItem | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);
  const gt = useGT();
  const onRewindToStep = ctx.onRewindToStep;
  const runId = projectedItem?.item.runId ?? null;
  const availability = runId === null ? null : stepRewindAvailability(ctx, runId);
  const unavailable = useUnavailableReason(availability);
  if (
    availability === null ||
    projectedItem === undefined ||
    projectedItem.visibility !== "local" ||
    runId === null ||
    (message.inputIntent !== "steer" && message.inputIntent !== "promoted_queued_to_steer")
  )
    return null;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost"
          data-steer-rewind={projectedItem.sourceItemId}
          disabled={activity.isRevertingCheckpoint || activity.isWorking}
          {...(unavailable === null ? {} : { "aria-disabled": true })}
          onClick={() =>
            unavailable !== null
              ? explainUnavailable(availability, unavailable)
              : onRewindToStep?.({ itemId: projectedItem.sourceItemId, runId, message })
          }
          aria-label={gt`Edit from here`}
        />
      }
      label={unavailable ?? <T>Edit from here</T>}
    >
      <PencilIcon className="size-3" />
    </SharedTooltipTrigger>
  );
}

/**
 * "Cut out" and "Rewind to here" on a step inside a turn: the first takes just that step out of
 * the conversation, the second everything from it on. In a work row they appear on hover, like
 * the row's timestamp; beside a reply they follow the reply's own actions.
 */
export function TimelineStepRewindButton({
  projectedItem,
  placement,
}: {
  readonly projectedItem: OrchestrationV2ProjectedTurnItem | undefined;
  readonly placement: "row" | "reply";
}) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);
  const gt = useGT();
  const onRewindToStep = ctx.onRewindToStep;
  const runId = projectedItem?.item.runId ?? null;
  const availability = runId === null ? null : stepRewindAvailability(ctx, runId);
  const unavailable = useUnavailableReason(availability);
  if (
    availability === null ||
    projectedItem === undefined ||
    runId === null ||
    !canRewindToStep(projectedItem)
  )
    return null;

  const action = (only: boolean) => (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size={placement === "row" ? "icon-micro" : "xs"}
          variant={placement === "row" ? "ghost-muted" : "ghost"}
          {...(only
            ? { "data-step-cut": projectedItem.sourceItemId }
            : { "data-step-rewind": projectedItem.sourceItemId })}
          disabled={activity.isRevertingCheckpoint || activity.isWorking}
          {...(unavailable === null ? {} : { "aria-disabled": true })}
          onClick={(event) => {
            // The row itself toggles its details.
            event.stopPropagation();
            if (unavailable !== null) explainUnavailable(availability, unavailable);
            else onRewindToStep?.({ itemId: projectedItem.sourceItemId, runId, only });
          }}
          onKeyDown={(event) => event.stopPropagation()}
          aria-label={only ? gt`Cut out` : gt`Rewind to here`}
        />
      }
      label={unavailable ?? (only ? <T>Cut out</T> : <T>Rewind to here</T>)}
    >
      {only ? <ScissorsIcon className="size-3" /> : <HistoryIcon className="size-3" />}
    </SharedTooltipTrigger>
  );
  if (placement === "reply") {
    return (
      <>
        {action(true)}
        {action(false)}
      </>
    );
  }
  return (
    // Takes no room until the row is hovered or focused, so labels keep their width.
    <span className="pointer-events-none absolute flex shrink-0 gap-0.5 opacity-0 group-hover/timeline-row:pointer-events-auto group-hover/timeline-row:static group-hover/timeline-row:opacity-100 group-focus-within/timeline-row:pointer-events-auto group-focus-within/timeline-row:static group-focus-within/timeline-row:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:static pointer-coarse:opacity-100">
      {action(true)}
      {action(false)}
    </span>
  );
}
