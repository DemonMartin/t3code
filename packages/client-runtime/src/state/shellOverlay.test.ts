import type { OrchestrationV2ShellSnapshot, OrchestrationV2ThreadShell } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";

import { EMPTY_SHELL_STATE } from "./shell.ts";
import { overlayShellSnapshot, withShellOverlay } from "./shellOverlay.ts";

const thread = (id: string, updatedAt: number, status: string) =>
  ({
    id,
    projectId: "project",
    status,
    updatedAt: DateTime.makeUnsafe(updatedAt),
  }) as unknown as OrchestrationV2ThreadShell;

const snapshot = (
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
  archived: ReadonlyArray<OrchestrationV2ThreadShell> = [],
  snapshotSequence = 7,
) =>
  ({
    schemaVersion: 1,
    snapshotSequence,
    threads,
    archivedThreads: archived,
    projects: [{ id: "project" }],
  }) as unknown as OrchestrationV2ShellSnapshot;

describe("overlayShellSnapshot", () => {
  it("replaces a cached row with a newer one and keeps the rest", () => {
    const cached = snapshot([thread("a", 1, "running"), thread("b", 1, "running")]);
    const next = overlayShellSnapshot(cached, snapshot([thread("a", 5, "completed")]));
    expect(next.threads.map((row) => [row.id, row.status])).toEqual([
      ["a", "completed"],
      ["b", "running"],
    ]);
    expect(next.snapshotSequence).toBe(7);
  });

  it("breaks a tie in favour of the newer snapshot", () => {
    const cached = snapshot([thread("a", 5, "running")], [], 30);
    expect(overlayShellSnapshot(cached, snapshot([thread("a", 5, "completed")], [], 20))).toBe(
      cached,
    );
  });

  it("keeps a cached row that is newer than the report", () => {
    const cached = snapshot([thread("a", 9, "running")]);
    expect(overlayShellSnapshot(cached, snapshot([thread("a", 5, "completed")]))).toBe(cached);
  });

  it("adds rows this client never saw, but not ones it saw archived", () => {
    const cached = snapshot([], [thread("gone", 1, "completed")]);
    const next = overlayShellSnapshot(
      cached,
      snapshot([thread("new", 1, "completed"), thread("gone", 2, "completed")]),
    );
    expect(next.threads.map((row) => row.id)).toEqual(["new"]);
  });
});

describe("withShellOverlay", () => {
  it("applies until the shell is live and at least as new", () => {
    const overlay = snapshot([thread("a", 1, "completed")]);
    const empty = withShellOverlay(EMPTY_SHELL_STATE, overlay);
    expect(empty.status).toBe("cached");
    expect(Option.getOrNull(empty.snapshot)?.threads).toHaveLength(1);
    const live = {
      ...EMPTY_SHELL_STATE,
      status: "live" as const,
      snapshot: Option.some(snapshot([], [], 7)),
    };
    expect(withShellOverlay(live, overlay)).toBe(live);
  });

  it("never shows a row older than one already shown on the way from cache to live", () => {
    // The controller saw the thread finish; this device's cache still has it working.
    const overlay = snapshot([thread("a", 5, "completed")], [], 20);
    const local = snapshot([thread("a", 1, "running")], [], 10);
    const steps = [
      { ...EMPTY_SHELL_STATE },
      { ...EMPTY_SHELL_STATE, status: "cached" as const, snapshot: Option.some(local) },
      { ...EMPTY_SHELL_STATE, status: "synchronizing" as const, snapshot: Option.some(local) },
      {
        ...EMPTY_SHELL_STATE,
        status: "synchronizing" as const,
        snapshot: Option.some(snapshot([thread("a", 3, "running")], [], 15)),
      },
      {
        ...EMPTY_SHELL_STATE,
        status: "live" as const,
        snapshot: Option.some(snapshot([thread("a", 6, "completed")], [], 21)),
      },
    ];
    let shownAt = 0;
    for (const step of steps) {
      const shown = Option.getOrNull(withShellOverlay(step, overlay).snapshot)?.threads[0];
      const at = DateTime.toEpochMillis(shown!.updatedAt);
      expect(at).toBeGreaterThanOrEqual(shownAt);
      shownAt = at;
    }
    expect(shownAt).toBe(6);
  });

  it("keeps the status it merged into while synchronizing", () => {
    const overlay = snapshot([thread("a", 5, "completed")], [], 20);
    const state = {
      ...EMPTY_SHELL_STATE,
      status: "synchronizing" as const,
      snapshot: Option.some(snapshot([thread("a", 1, "running")], [], 10)),
    };
    const shown = withShellOverlay(state, overlay);
    expect(shown.status).toBe("synchronizing");
    expect(Option.getOrNull(shown.snapshot)?.threads[0]?.status).toBe("completed");
  });

  it("lets a live shell that is behind the overlay take the overlay's newer rows", () => {
    const overlay = snapshot([thread("a", 5, "completed")], [], 20);
    const live = {
      ...EMPTY_SHELL_STATE,
      status: "live" as const,
      snapshot: Option.some(snapshot([thread("a", 1, "running")], [], 10)),
    };
    expect(Option.getOrNull(withShellOverlay(live, overlay).snapshot)?.threads[0]?.status).toBe(
      "completed",
    );
  });
});
