import { expect, it } from "vite-plus/test";

import { ariaTreeWithin, compactAriaTree } from "./previewSnapshotText.ts";

const tree = `- generic [ref=a1] [box=0,0,390,844]:
  - generic [ref=a2] [box=0,0,390,844]:
    - navigation "Domains" [ref=a3] [box=0,44,47,242]:
      - link "Search" [ref=a4] [cursor=pointer] [box=6,50,35,32]:
        - /url: /search
    - generic [ref=a5] [box=0,795,47,49]: Ad
    - generic [ref=a6] [cursor=pointer] [box=0,0,1,1]: Open menu
  - main [ref=a7]:
    - generic [ref=a8]:
      - heading "Keys" [level=1] [ref=a9]
- dialog "Confirm" [ref=a10]`;

it("drops layout from an ARIA tree and keeps what can be named or clicked", () => {
  expect(compactAriaTree(tree)).toBe(`- navigation "Domains" [ref=a3]:
  - link "Search" [ref=a4]:
    - /url: /search
- text: Ad
- generic [ref=a6]: Open menu
- main [ref=a7]:
  - heading "Keys" [level=1] [ref=a9]
- dialog "Confirm" [ref=a10]`);
});

it("narrows an ARIA tree to one element, by role before name", () => {
  const compact = compactAriaTree(tree);
  expect(ariaTreeWithin(compact, "main")).toBe(
    `- main [ref=a7]:\n  - heading "Keys" [level=1] [ref=a9]`,
  );
  expect(ariaTreeWithin(compact, "search")).toBe(`- link "Search" [ref=a4]:\n  - /url: /search`);
  expect(ariaTreeWithin(compact, "missing")).toBeUndefined();
});
