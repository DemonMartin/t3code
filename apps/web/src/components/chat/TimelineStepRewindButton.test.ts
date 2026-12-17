// oxlint-disable t3code/no-mock-soup-in-tests -- fork tests written before the rule; they stub app singletons only.
import type { RunId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

vi.mock("../ui/toast", () => ({ toastManager: { add: vi.fn() } }));

import { stepRewindAvailability } from "./TimelineStepRewindButton";
import type { TimelineRowSharedState } from "./timelineRowContext";

const runId = "run-1" as RunId;
const runs = [
  { id: runId, providerInstanceId: "codex" },
] as unknown as TimelineRowSharedState["runs"];
const onRewindToStep = () => {};

it("enables step actions only where the agent can rewind and the environment is connected", () => {
  expect(
    stepRewindAvailability(
      {
        runs,
        onRewindToStep,
        stepRewindInstanceIds: new Set(["codex"]),
        stepRewindUnavailable: undefined,
      },
      runId,
    ),
  ).toEqual({ kind: "enabled" });
});

it("shows them disabled, naming the agent, when it cannot rewind into a turn", () => {
  expect(
    stepRewindAvailability(
      {
        runs,
        onRewindToStep,
        stepRewindInstanceIds: new Set(["claude"]),
        stepRewindUnavailable: { offline: null, agentNames: new Map([["codex", "Codex"]]) },
      },
      runId,
    ),
  ).toEqual({ kind: "unsupported", agent: "Codex" });
});

it("shows them disabled with a start while the environment is not connected", () => {
  const start = () => {};
  expect(
    stepRewindAvailability(
      {
        runs,
        onRewindToStep: undefined,
        stepRewindInstanceIds: new Set(),
        stepRewindUnavailable: { offline: { start }, agentNames: new Map() },
      },
      runId,
    ),
  ).toEqual({ kind: "offline", start });
});

it("hides them where no reason is given, or for a run it does not know", () => {
  const ctx = {
    runs,
    onRewindToStep: undefined,
    stepRewindInstanceIds: new Set<string>(),
    stepRewindUnavailable: undefined,
  };
  expect(stepRewindAvailability(ctx, runId)).toBeNull();
  expect(
    stepRewindAvailability(
      { ...ctx, stepRewindUnavailable: { offline: null, agentNames: new Map() } },
      "other" as RunId,
    ),
  ).toBeNull();
});
