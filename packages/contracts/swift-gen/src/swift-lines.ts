// Layout helpers shared by the renderers: Swift source as an array of lines, 4-space indents.

/** The line width the generated Swift keeps to where it can (long names may still exceed it). */
const maxLineLength = 100;

export const indent = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
  lines.map((line) => (line === "" ? "" : `    ${line}`));

/**
 * `head(a, b) tail` on one line when it fits (at the given indent level), otherwise one item per
 * line: `head(` / `    a,` / `    b` / `) tail`.
 */
export const wrapList = (
  head: string,
  items: ReadonlyArray<string>,
  tail: string,
  level: number,
): ReadonlyArray<string> => {
  const oneLine = `${head}(${items.join(", ")})${tail}`;
  if (oneLine.length + level * 4 <= maxLineLength || items.length === 0) return [oneLine];
  const last = items.length - 1;
  return [
    `${head}(`,
    ...indent(items.map((item, index) => (index === last ? item : `${item},`))),
    `)${tail}`,
  ];
};
