import {
  type OrchestrationProjectShell,
  OrchestrationV2ShellSnapshot,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

// A sandbox holds a thread or two; the cap keeps a busy machine's report small.
const MAX_THREADS = 20;

const encodeShellSnapshot = Schema.encodeSync(Schema.toCodecJson(OrchestrationV2ShellSnapshot));

/** The top-level threads a plugin shows for this environment: no subagents, nothing archived. */
export function activityShellThreads(
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
): ReadonlyArray<OrchestrationV2ThreadShell> {
  return threads
    .filter(
      (thread) => thread.archivedAt === null && thread.lineage.relationshipToParent !== "subagent",
    )
    .toSorted(
      (left, right) =>
        DateTime.toEpochMillis(right.updatedAt) - DateTime.toEpochMillis(left.updatedAt),
    )
    .slice(0, MAX_THREADS);
}

/**
 * Those threads and their projects as a JSON shell snapshot: what a plugin needs to show this
 * environment's sidebar rows while clients cannot reach it.
 */
export function activityShell(input: {
  readonly schemaVersion: number;
  readonly snapshotSequence: number;
  readonly threads: ReadonlyArray<OrchestrationV2ThreadShell>;
  readonly projects: ReadonlyArray<OrchestrationProjectShell>;
}): { readonly shell?: Schema.Json; readonly shellError?: string } {
  const projectIds = new Set(input.threads.map((thread) => thread.projectId));
  try {
    return {
      shell: encodeShellSnapshot({
        schemaVersion: input.schemaVersion,
        snapshotSequence: input.snapshotSequence,
        threads: input.threads,
        archivedThreads: [],
        projects: input.projects.filter((project) => projectIds.has(project.id)),
      }) as Schema.Json,
    };
  } catch (error) {
    // The activity itself (what keeps the sandbox running) must not depend on the rows.
    return { shellError: String(error instanceof Error ? error.message : error).slice(0, 500) };
  }
}
