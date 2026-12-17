import { useAtomValue } from "@effect/atom-react";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId, PluginPermission, type ScopedThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { managedPluginEnvironmentsAtom, pluginCatalogsAtom } from "./plugins";
import { serverEnvironment } from "./server";

const SavedTranscriptItem = Schema.Struct({
  position: Schema.Number,
  itemId: Schema.String,
  type: Schema.String,
  title: Schema.optional(Schema.NullOr(Schema.String)),
  text: Schema.optional(Schema.NullOr(Schema.String)),
  status: Schema.optional(Schema.NullOr(Schema.String)),
  updatedAt: Schema.String,
});

const SavedTranscript = Schema.Struct({
  items: Schema.Array(SavedTranscriptItem),
  cachedAt: Schema.optional(Schema.NullOr(Schema.Number)),
});
// The plugin answers in pages that fit the host's message limit; `next` is the following page's
// cursor, absent or null on the last.
const SavedTranscriptPage = Schema.Struct({
  ...SavedTranscript.fields,
  next: Schema.optional(Schema.NullOr(Schema.Number)),
});
const MAX_TRANSCRIPT_PAGES = 50;
export type SavedTranscript = typeof SavedTranscript.Type;

const decodePage = Schema.decodeUnknownOption(SavedTranscriptPage);
const decodeRequest = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      environmentId: Schema.String,
      pluginId: Schema.String,
      permission: PluginPermission,
      threadId: Schema.String,
    }),
  ),
);

// The last copy each thread showed, kept while a newer one is read so the page does not blink.
const lastTranscripts = new Map<string, SavedTranscript>();

const transcriptAtom = Atom.family((request: string) =>
  Atom.make(
    Effect.promise(async (): Promise<SavedTranscript | null> => {
      const decoded = Option.getOrNull(decodeRequest(request));
      if (decoded === null) return null;
      const items: Array<SavedTranscript["items"][number]> = [];
      let cachedAt: number | null | undefined;
      let cursor: number | null = 0;
      for (let page = 0; cursor !== null && page < MAX_TRANSCRIPT_PAGES; page++) {
        const at: number = cursor;
        const outcome = await runAtomCommand(
          appAtomRegistry,
          serverEnvironment.executePluginCommand,
          {
            environmentId: EnvironmentId.make(decoded.environmentId),
            input: {
              pluginId: decoded.pluginId,
              commandId: "transcript",
              permission: decoded.permission,
              input: { threadId: decoded.threadId, cursor: at },
            },
          },
          { label: "managed-environment:transcript", reportFailure: false },
        );
        if (outcome._tag !== "Success") return items.length > 0 ? { items, cachedAt } : null;
        const part = Option.getOrNull(decodePage(outcome.value));
        if (part === null) return items.length > 0 ? { items, cachedAt } : null;
        items.push(...part.items);
        cachedAt = part.cachedAt;
        cursor = part.next ?? null;
      }
      const transcript: SavedTranscript = { items, cachedAt };
      lastTranscripts.set(decoded.threadId, transcript);
      return transcript;
    }),
  ).pipe(Atom.setIdleTTL("5 minutes")),
);

/**
 * The managing plugin's saved copy of a thread on a managed environment, read from its owner (the
 * controller) so it shows while the environment is stopped or starting. Read again whenever the
 * thread's row says it changed. Null for other environments or a plugin without the command.
 */
export function useManagedTranscript(
  threadRef: ScopedThreadRef | null,
  /** The thread row's ISO time, so a newer row reads the copy again. */
  threadUpdatedAt: string | null,
): SavedTranscript | null {
  const resources = useAtomValue(managedPluginEnvironmentsAtom);
  const catalogs = useAtomValue(pluginCatalogsAtom);
  const resource =
    threadRef === null
      ? undefined
      : resources.find((candidate) => candidate.environmentId === threadRef.environmentId);
  const command = resource
    ? catalogs
        .find((row) => row.environmentId === resource.owner.environmentId)
        ?.catalog?.plugins.find((plugin) => plugin.id === resource.owner.pluginId)
        ?.commands.find((candidate) => candidate.id === "transcript")
    : undefined;
  const request =
    resource && command && threadRef
      ? JSON.stringify({
          environmentId: resource.owner.environmentId,
          pluginId: resource.owner.pluginId,
          permission: command.permission,
          threadId: threadRef.threadId,
          at: threadUpdatedAt,
        })
      : null;
  const result = useAtomValue(request === null ? noTranscriptAtom : transcriptAtom(request));
  if (threadRef === null || request === null) return null;
  return (
    AsyncResult.getOrElse(result, () => null) ?? lastTranscripts.get(threadRef.threadId) ?? null
  );
}

const noTranscriptAtom = Atom.make(AsyncResult.success<SavedTranscript | null>(null));

/**
 * Whether the saved copy stands in for the timeline: until the environment is connected and the
 * thread synced, and only while it is newer than what this device holds itself.
 */
export function showSavedTranscript(input: {
  readonly transcript: SavedTranscript | null;
  readonly live: boolean;
  readonly localUpdatedAt: DateTime.Utc | null;
}): boolean {
  if (input.live || input.transcript === null || input.transcript.items.length === 0) return false;
  if (input.localUpdatedAt === null) return true;
  const local = DateTime.toEpochMillis(input.localUpdatedAt);
  return input.transcript.items.some((item) => Date.parse(item.updatedAt) > local);
}
