import type { EnvironmentId, OrchestrationV2ShellSnapshot } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import type { EnvironmentShellState } from "./environmentShells.ts";

/**
 * Shell rows another party saw more recently than this client, by environment: a plugin that
 * manages an environment reports what its threads looked like when it last read them. They stand
 * in for this client's cached rows only while it is not connected to that environment.
 */
export const environmentShellOverlaysAtom = Atom.make<
  ReadonlyMap<EnvironmentId, OrchestrationV2ShellSnapshot>
>(new Map()).pipe(Atom.keepAlive, Atom.withLabel("environment-shell-overlays"));

/**
 * A thread's row from the overlay replaces the cached one when it is newer; at the same time the
 * newer snapshot (by sequence) wins. So whichever source saw a row last shows it, and a row never
 * goes back to older data as the sources change.
 */
export function overlayShellSnapshot(
  cached: OrchestrationV2ShellSnapshot | null,
  overlay: OrchestrationV2ShellSnapshot,
): OrchestrationV2ShellSnapshot {
  if (cached === null) return overlay;
  const overlayNewer = overlay.snapshotSequence >= cached.snapshotSequence;
  const newer = new Map(overlay.threads.map((thread) => [thread.id, thread] as const));
  let changed = false;
  const threads = cached.threads.map((thread) => {
    const seen = newer.get(thread.id);
    if (seen === undefined) return thread;
    newer.delete(thread.id);
    const seenAt = DateTime.toEpochMillis(seen.updatedAt);
    const cachedAt = DateTime.toEpochMillis(thread.updatedAt);
    if (seenAt < cachedAt || (seenAt === cachedAt && !overlayNewer)) return thread;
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

/**
 * The state views read. Until the shell is live the overlay merges with whatever this client
 * holds, synchronizing included, so a list does not fall back to this device's older cache on
 * the way to live data. A live shell stands alone once it is at least as new as the overlay.
 */
export function withShellOverlay(
  state: EnvironmentShellState,
  overlay: OrchestrationV2ShellSnapshot | undefined,
): EnvironmentShellState {
  if (overlay === undefined) return state;
  const cached = Option.getOrNull(state.snapshot);
  if (
    state.status === "live" &&
    (cached === null || cached.snapshotSequence >= overlay.snapshotSequence)
  )
    return state;
  const snapshot = overlayShellSnapshot(cached, overlay);
  if (snapshot === cached) return state;
  return {
    ...state,
    snapshot: Option.some(snapshot),
    status: state.status === "empty" ? "cached" : state.status,
  };
}
