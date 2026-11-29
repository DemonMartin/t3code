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
) =>
  ({
    schemaVersion: 1,
    snapshotSequence: 7,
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
  it("applies only while the environment is not connected", () => {
    const overlay = snapshot([thread("a", 1, "completed")]);
    const empty = withShellOverlay(EMPTY_SHELL_STATE, overlay);
    expect(empty.status).toBe("cached");
    expect(Option.getOrNull(empty.snapshot)?.threads).toHaveLength(1);
    const live = { ...EMPTY_SHELL_STATE, status: "live" as const };
    expect(withShellOverlay(live, overlay)).toBe(live);
  });
});
