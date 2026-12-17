// oxlint-disable t3code/no-mock-soup-in-tests -- fork tests written before the rule; they stub app singletons only.
import { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { it } from "@effect/vitest";
import { beforeEach, expect, vi } from "vite-plus/test";

import { managedWakeReasonForCommand } from "./managedEnvironmentWakePolicy";

const state = vi.hoisted(() => ({
  wake: vi.fn(),
  installed: null as null | { wake: (environmentId: string, label: string) => unknown },
}));

vi.mock("../../rpc/atomRegistry", () => ({
  appAtomRegistry: {
    set: (_atom: unknown, value: typeof state.installed) => {
      state.installed = value;
    },
    get: () => false,
    subscribe: () => () => {},
  },
}));
vi.mock("../../state/managedEnvironmentWake", () => ({
  managedEnvironmentConnectedAtom: () => null,
  managedEnvironmentDidNotStart: () => "did not start",
  readManagedEnvironment: () => undefined,
  wakeManagedEnvironment: state.wake,
}));
vi.mock("../../state/plugins", () => ({ managedPluginEnvironmentsAtom: {} }));
vi.mock("../../connection/catalog", () => ({ environmentCatalog: {} }));
vi.mock("../ui/toast", () => ({ toastManager: { add: () => "toast", close: () => {} } }));
vi.mock("../../threadRoutes", () => ({
  resolveThreadRouteTarget: () => ({
    kind: "server",
    threadRef: { environmentId: "sandbox", threadId: "thread" },
  }),
}));

import { startManagedEnvironmentWake } from "./managedEnvironmentWakeService";

const router = { state: { matches: [{ params: {} }] }, subscribe: vi.fn() };

beforeEach(() => {
  state.wake.mockReset().mockReturnValue(null);
  router.subscribe.mockReset();
  startManagedEnvironmentWake(router as never);
});

it("never starts a sandbox because its thread was opened", () => {
  expect(router.subscribe).not.toHaveBeenCalled();
  expect(state.wake).not.toHaveBeenCalled();
});

it.effect("starts the on-screen thread's sandbox for a send, with its reason", () =>
  Effect.gen(function* () {
    const wake = (environmentId: string, label: string) =>
      state.installed!.wake(environmentId, label) as Effect.Effect<boolean>;
    const sandbox = EnvironmentId.make("sandbox");
    yield* wake(sandbox, "environment-data:commands:thread:start-turn");
    expect(state.wake).toHaveBeenCalledWith(sandbox, "send");
    state.wake.mockClear();
    for (const label of [
      "environment-data:commands:thread:settle",
      "environment-data:commands:thread:snooze",
      "environment-data:commands:thread:archive",
      "environment-data:commands:thread:pin",
      "environment-data:commands:thread:set-auto-settle",
      "environment-data:commands:thread:regenerate-title",
      "environment-data:commands:thread:visit",
    ])
      expect(yield* wake(sandbox, label)).toBe(false);
    yield* wake(EnvironmentId.make("other"), "environment-data:commands:thread:start-turn");
    expect(state.wake).not.toHaveBeenCalled();
  }),
);

it("wakes only for allowed commands in the thread on screen, after a user gesture", () => {
  const ask = (label: string, environmentId = "a", userGesture = true) =>
    managedWakeReasonForCommand({ label, environmentId, activeEnvironmentId: "a", userGesture });
  expect(ask("environment-data:commands:thread:start-turn")).toBe("send");
  expect(ask("environment-data:commands:thread:revert-checkpoint")).toBe("explicit");
  expect(ask("environment-data:terminal:open")).toBe("explicit");
  expect(ask("environment-data:commands:thread:unsettle")).toBeNull();
  expect(ask("environment-data:commands:thread:unsnooze")).toBeNull();
  expect(ask("environment-data:commands:thread:start-turn", "b")).toBeNull();
  expect(ask("environment-data:commands:thread:start-turn", "a", false)).toBeNull();
});
