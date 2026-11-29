import type { EnvironmentId, OrchestrationV2ShellSnapshot } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import type { EnvironmentShellState } from "./shell.ts";

/**
 * Shell rows another party saw more recently than this client, by environment: a plugin that
 * manages an environment reports what its threads looked like when it last read them. They stand
 * in for this client's cached rows only while it is not connected to that environment.
 */
export const environmentShellOverlaysAtom = Atom.make<
  ReadonlyMap<EnvironmentId, OrchestrationV2ShellSnapshot>
>(new Map()).pipe(Atom.keepAlive, Atom.withLabel("environment-shell-overlays"));

/** A thread's row from the overlay replaces the cached one when it is at least as new. */
export function overlayShellSnapshot(
  cached: OrchestrationV2ShellSnapshot | null,
  overlay: OrchestrationV2ShellSnapshot,
): OrchestrationV2ShellSnapshot {
  if (cached === null) return overlay;
  const newer = new Map(overlay.threads.map((thread) => [thread.id, thread] as const));
  let changed = false;
  const threads = cached.threads.map((thread) => {
    const seen = newer.get(thread.id);
    if (seen === undefined) return thread;
    newer.delete(thread.id);
    if (DateTime.toEpochMillis(seen.updatedAt) < DateTime.toEpochMillis(thread.updatedAt))
      return thread;
    changed ||= seen !== thread;
    return seen;
  });
  // Archived here means archived since the plugin read it; that row stays archived.
  const archived = new Set(cached.archivedThreads.map((thread) => thread.id));
  for (const thread of newer.values()) {
    if (archived.has(thread.id)) continue;
    threads.push(thread);
    changed = true;
  }
  const projectIds = new Set(cached.projects.map((project) => project.id));
  const missingProjects = overlay.projects.filter((project) => !projectIds.has(project.id));
  if (!changed && missingProjects.length === 0) return cached;
  return {
    ...cached,
    threads,
    projects:
      missingProjects.length === 0 ? cached.projects : [...cached.projects, ...missingProjects],
  };
}

/** The state views read: the overlay applies while the shell is not live or synchronizing. */
export function withShellOverlay(
  state: EnvironmentShellState,
  overlay: OrchestrationV2ShellSnapshot | undefined,
): EnvironmentShellState {
  if (overlay === undefined || (state.status !== "empty" && state.status !== "cached"))
    return state;
  const cached = Option.getOrNull(state.snapshot);
  const snapshot = overlayShellSnapshot(cached, overlay);
  if (snapshot === cached) return state;
  return { ...state, snapshot: Option.some(snapshot), status: "cached" };
}
