import {
  type OrchestrationProjectShell,
  OrchestrationV2ShellSnapshot,
  type OrchestrationV2ThreadShellSnapshot,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

// A sandbox holds a thread or two; the cap keeps a busy machine's report small.
const MAX_THREADS = 20;

const encodeShellSnapshot = Schema.encodeSync(Schema.toCodecJson(OrchestrationV2ShellSnapshot));

/**
 * The top-level threads (no subagents, nothing archived) and their projects, encoded as JSON:
 * what a plugin needs to show this environment's sidebar rows while clients cannot reach it.
 */
export function activityShell(
  snapshot: OrchestrationV2ThreadShellSnapshot,
  projects: ReadonlyArray<OrchestrationProjectShell>,
): {
  readonly shell?: Schema.Json;
  readonly shellError?: string;
} {
  const threads = snapshot.threads
    .filter(
      (thread) => thread.archivedAt === null && thread.lineage.relationshipToParent !== "subagent",
    )
    .toSorted(
      (left, right) =>
        DateTime.toEpochMillis(right.updatedAt) - DateTime.toEpochMillis(left.updatedAt),
    )
    .slice(0, MAX_THREADS);
  const projectIds = new Set(threads.map((thread) => thread.projectId));
  try {
    return {
      shell: encodeShellSnapshot({
        schemaVersion: snapshot.schemaVersion,
        snapshotSequence: snapshot.snapshotSequence,
        threads,
        archivedThreads: [],
        projects: projects.filter((project) => projectIds.has(project.id)),
      }),
    };
  } catch (error) {
    // The activity itself (what keeps the sandbox running) must not depend on the rows.
    return { shellError: String(error instanceof Error ? error.message : error).slice(0, 500) };
  }
}
