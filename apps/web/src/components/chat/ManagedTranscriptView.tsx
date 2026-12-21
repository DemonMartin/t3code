import { T } from "gt-react";
import { ArchiveIcon, WrenchIcon } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import ChatMarkdown from "../ChatMarkdown";
import { Spinner } from "../ui/spinner";
import type { SavedTranscript } from "../../state/managedTranscript";

/**
 * A thread's saved copy, read-only, while its sandbox is stopped or still starting: messages as
 * messages, everything else one line each. The live timeline replaces it once the thread syncs.
 */
export function ManagedTranscriptView(props: {
  readonly transcript: SavedTranscript;
  readonly starting: boolean;
  readonly bottomInset: number;
}) {
  // Opens at the newest message, like the live timeline, and follows items read in later pages
  // unless the reader has scrolled up.
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const count = props.transcript.items.length;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the scroll container (a DOM node) at the newest item as pages arrive
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && pinned.current && count > 0) element.scrollTop = element.scrollHeight;
  }, [count]);
  return (
    <div
      ref={scroller}
      onScroll={(event) => {
        const element = event.currentTarget;
        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both"
      data-managed-transcript="true"
    >
      <div
        className="mx-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-3 px-4 pt-4"
        style={{ paddingBottom: props.bottomInset + 16 }}
      >
        <div className="flex items-center gap-2 self-center rounded-full border px-3 py-1 text-muted-foreground text-xs">
          {props.starting ? (
            <>
              <Spinner size="xs" aria-hidden="true" />
              <T>Sandbox starting…</T>
            </>
          ) : (
            <>
              <ArchiveIcon className="size-3" aria-hidden="true" />
              <T>Saved copy. The sandbox starts when you send a message.</T>
            </>
          )}
        </div>
        {props.transcript.items.map((item) => {
          const text = item.text ?? "";
          if (item.type === "user_message")
            return (
              <div
                key={item.itemId}
                className="max-w-[80%] self-end whitespace-pre-wrap break-words rounded-2xl bg-secondary px-4 py-2 text-sm"
              >
                {text}
              </div>
            );
          if (item.type === "assistant_message")
            return <ChatMarkdown key={item.itemId} text={text} cwd={undefined} />;
          return (
            <div
              key={item.itemId}
              className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs"
            >
              <WrenchIcon className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.title ?? (text.split("\n")[0] || item.type)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
