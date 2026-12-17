import { NodeId, RunId } from "@t3tools/contracts";
import { DateTime } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
  createOrchestrationV2TurnItemVisibility,
  isOrchestrationV2TurnItemVisible,
  looksLikeInterimNarration,
} from "./orchestrationV2Timeline.ts";

const runId = RunId.make("run:timeline-visibility");
const nodeId = NodeId.make("node:timeline-visibility");
const otherRunId = RunId.make("run:timeline-visibility:other");
const otherNodeId = NodeId.make("node:timeline-visibility:other");
type VisibilityInput = Parameters<typeof createOrchestrationV2TurnItemVisibility>[0];

const ordinaryStatuses = [
  "preparing",
  "starting",
  "running",
  "waiting",
  "completed",
  "interrupted",
  "failed",
] as const;

describe.each([
  ["point", isOrchestrationV2TurnItemVisible],
  [
    "indexed",
    (input: Parameters<typeof isOrchestrationV2TurnItemVisible>[0]) =>
      createOrchestrationV2TurnItemVisibility(input)(input.item),
  ],
] as const)("%s timeline visibility", (_, isVisible) => {
  it("hides unpaired interruption results from superseded attempts", () => {
    expect(
      isVisible({
        item: { type: "run_interrupt_result", runId, nodeId },
        runs: [{ id: runId, status: "running" }],
        attempts: [{ runId, rootNodeId: nodeId, status: "superseded" }],
        items: [{ type: "run_interrupt_result", runId, nodeId }],
      }),
    ).toBe(false);
  });

  it.each([
    { status: "running", visible: true },
    { status: "rolled_back", visible: false },
  ] as const)(
    "keeps paired superseded results unless the run is rolled back ($status)",
    ({ status, visible }) => {
      expect(
        isVisible({
          item: { type: "run_interrupt_result", runId, nodeId },
          runs: [{ id: runId, status }],
          attempts: [{ runId, rootNodeId: nodeId, status: "superseded" }],
          items: [
            { type: "run_interrupt_request", runId, nodeId },
            { type: "run_interrupt_result", runId, nodeId },
          ],
        }),
      ).toBe(visible);
    },
  );

  it("keeps interruption results from terminal attempts without a request", () => {
    expect(
      isVisible({
        item: { type: "run_interrupt_result", runId, nodeId },
        runs: [{ id: runId, status: "interrupted" }],
        attempts: [{ runId, rootNodeId: nodeId, status: "interrupted" }],
        items: [{ type: "run_interrupt_result", runId, nodeId }],
      }),
    ).toBe(true);
  });

  it.each<{
    status: VisibilityInput["runs"][number]["status"];
    startedAt?: string;
    hidden: string[];
  }>([
    ...ordinaryStatuses.map((status) => ({ status, hidden: [] })),
    { status: "queued", hidden: ["queued"] },
    { status: "cancelled", hidden: ["queued"] },
    { status: "cancelled", startedAt: "2026-11-23T06:11:54.535Z", hidden: [] },
    {
      status: "rolled_back",
      hidden: ["queued", "start", "steer", "promoted", "legacy", "assistant", "request", "result"],
    },
  ])(
    "keeps the correct transcript rows for $status runs (started $startedAt)",
    ({ status, startedAt, hidden }) => {
      const rows = [
        { id: "queued", type: "user_message", inputIntent: "queued_turn", runId, nodeId },
        { id: "start", type: "user_message", inputIntent: "turn_start", runId, nodeId },
        { id: "steer", type: "user_message", inputIntent: "steer", runId, nodeId },
        {
          id: "promoted",
          type: "user_message",
          inputIntent: "promoted_queued_to_steer",
          runId,
          nodeId,
        },
        { id: "legacy", type: "user_message", runId, nodeId },
        { id: "assistant", type: "assistant_message", inputIntent: "queued_turn", runId, nodeId },
        { id: "request", type: "run_interrupt_request", runId, nodeId },
        { id: "result", type: "run_interrupt_result", runId, nodeId },
        { id: "null", type: "user_message", inputIntent: "queued_turn", runId: null, nodeId },
        {
          id: "missing",
          type: "user_message",
          inputIntent: "queued_turn",
          runId: otherRunId,
          nodeId,
        },
      ] satisfies ReadonlyArray<VisibilityInput["items"][number] & { id: string }>;
      const input = {
        runs: [
          {
            id: runId,
            status,
            ...(startedAt === undefined ? {} : { startedAt: DateTime.makeUnsafe(startedAt) }),
          },
        ],
        attempts: [],
        items: rows,
      } satisfies VisibilityInput;
      expect(rows.filter((item) => isVisible({ ...input, item })).map((item) => item.id)).toEqual(
        [
          "queued",
          "start",
          "steer",
          "promoted",
          "legacy",
          "assistant",
          "request",
          "result",
          "null",
          "missing",
        ].filter((id) => !hidden.some((hiddenId) => hiddenId === id)),
      );
    },
  );

  it.each([
    { name: "unpaired", runId, nodeId, requests: [], visible: false },
    { name: "other run", runId: otherRunId, nodeId, requests: [], visible: true },
    {
      name: "unknown root",
      runId,
      nodeId: NodeId.make("node:unknown"),
      requests: [],
      visible: true,
    },
    { name: "other request", runId, nodeId, requests: [otherRunId], visible: false },
    { name: "paired request", runId, nodeId, requests: [runId], visible: true },
  ] satisfies ReadonlyArray<{
    name: string;
    runId: VisibilityInput["items"][number]["runId"];
    nodeId: VisibilityInput["items"][number]["nodeId"];
    requests: VisibilityInput["items"][number]["runId"][];
    visible: boolean;
  }>)("matches superseded roots and requests for $name results", (row) => {
    const item = { type: "run_interrupt_result", runId: row.runId, nodeId: row.nodeId } as const;
    const requests = row.requests.map((requestRunId) => ({
      type: "run_interrupt_request" as const,
      runId: requestRunId,
      nodeId: otherNodeId,
    }));
    for (const items of [
      [...requests, item],
      [item, ...requests],
    ]) {
      expect(
        isVisible({
          item,
          runs: [],
          attempts: [
            { runId, rootNodeId: nodeId, status: "superseded" },
            { runId, rootNodeId: otherNodeId, status: "superseded" },
          ],
          items,
        }),
      ).toBe(row.visible);
    }
  });
});

describe("a rewind into a run", () => {
  const run = {
    id: runId,
    status: "completed" as const,
    truncations: [{ fromOrdinal: 5, at: "2026-11-26T10:00:00.000Z" }],
  };
  const rows = [3, 4, 5, 9].map((ordinal) => ({
    type: "dynamic_tool" as const,
    runId,
    nodeId,
    ordinal,
  }));

  it("hides the run's items from the cut on", () => {
    const visible = createOrchestrationV2TurnItemVisibility({
      runs: [run],
      attempts: [],
      items: rows,
    });
    expect(rows.filter(visible).map((row) => row.ordinal)).toEqual([3, 4]);
    expect(
      rows
        .filter((item) =>
          isOrchestrationV2TurnItemVisible({ item, runs: [run], attempts: [], items: rows }),
        )
        .map((row) => row.ordinal),
    ).toEqual([3, 4]);
  });

  it("leaves other runs and rows without an ordinal alone", () => {
    const visible = createOrchestrationV2TurnItemVisibility({
      runs: [run],
      attempts: [],
      items: rows,
    });
    expect(
      visible({ type: "dynamic_tool", runId: RunId.make("run:other"), nodeId, ordinal: 9 }),
    ).toBe(true);
    expect(visible({ type: "dynamic_tool", runId, nodeId })).toBe(true);
  });
});

describe("a step cut out of a run", () => {
  const run = {
    id: runId,
    status: "completed" as const,
    truncations: [{ fromOrdinal: 4, toOrdinal: 7, at: "2026-11-26T10:00:00.000Z" }],
  };
  const row = (ordinal: number, type: "dynamic_tool" | "user_message" = "dynamic_tool") => ({
    type,
    runId,
    nodeId,
    ordinal,
    ...(type === "user_message" ? { inputIntent: "steer" as const } : {}),
  });

  it("hides the step's rows, and neither what follows nor what the user sent meanwhile", () => {
    const rows = [row(3), row(4), row(5, "user_message"), row(6), row(7), row(9)];
    const visible = createOrchestrationV2TurnItemVisibility({
      runs: [run],
      attempts: [],
      items: rows,
    });
    expect(rows.filter(visible).map((item) => item.ordinal)).toEqual([3, 5, 7, 9]);
  });
});

describe("looksLikeInterimNarration", () => {
  it.each([
    ["Let me check the changed files.", true],
    ["I'm still running the build.", true],
    ["Let me know if you want changes.", false],
    ["Let me summarise: the build passes.", false],
    ["No files were changed.", false],
  ])("%j is narration: %s", (text, expected) => {
    expect(looksLikeInterimNarration(text)).toBe(expected);
  });
});
