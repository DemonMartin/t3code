/**
 * What an agent needs from a page's ARIA tree. A snapshot stays in the agent's context for every
 * later step, and most of a tree is layout: positions, and wrappers with no name that hold one
 * more wrapper. Elements an agent can name or act on keep their line and their ref.
 */
const LINE = /^( *)- (.*)$/;
const indentOf = (line: string) => line.length - line.trimStart().length;

export function compactAriaTree(tree: string): string {
  const kept: Array<string> = [];
  // Indents of the dropped wrappers the current line sits in; each moves it one level out.
  const dropped: Array<number> = [];
  for (const line of tree.split("\n")) {
    const match = LINE.exec(line);
    if (match === null) {
      kept.push(line);
      continue;
    }
    const indent = match[1]!.length;
    while (dropped.length > 0 && indent <= dropped.at(-1)!) dropped.pop();
    const body = match[2]!.replace(/ \[box=[^\]]*\]/g, "");
    if (/^generic(?: \[ref=[^\]]*\])?:?$/.test(body)) {
      dropped.push(indent);
      continue;
    }
    // Plain text in a wrapper is read, not acted on.
    const text = body
      .replace(/^generic \[ref=[^\]]*\]: /, "text: ")
      .replace(" [cursor=pointer]", "");
    kept.push(`${" ".repeat(indent - 2 * dropped.length)}- ${text}`);
  }
  return kept.join("\n");
}

/** The first element with this role, or else whose line names it, with what it contains. */
export function ariaTreeWithin(tree: string, within: string): string | undefined {
  const lines = tree.split("\n");
  const wanted = within.trim().toLowerCase();
  const role = lines.findIndex(
    (line) => LINE.exec(line)?.[2]?.split(/[ :]/, 1)[0]?.toLowerCase() === wanted,
  );
  const start = role === -1 ? lines.findIndex((l) => l.toLowerCase().includes(wanted)) : role;
  if (start === -1) return undefined;
  const indent = indentOf(lines[start]!);
  const length = lines
    .slice(start + 1)
    .findIndex((line) => line !== "" && indentOf(line) <= indent);
  return lines
    .slice(start, length === -1 ? undefined : start + 1 + length)
    .map((line) => line.slice(indent))
    .join("\n");
}
