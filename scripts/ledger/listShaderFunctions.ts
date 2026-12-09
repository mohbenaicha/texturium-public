// GLSL text to its function definitions (tooling/ledger-check R3, R5).
export interface FunctionRecord {
  name: string;
  /** The function's code with comments, spacing and line endings made irrelevant. */
  code: string;
}

// No brace-depth test: preprocessor branches may leave braces unbalanced, and GLSL allows this shape nowhere else.
// The vector and matrix types are open-ended because a template hole may supply the size.
const DEFINITION =
  /\b(?:void|float|int|uint|bool|(?:[biu]?vec|mat)\w*|[A-Z]\w*)(?:\s*\[\w*\])?\s+([A-Za-z_]\w*)\s*\([^():;{}]*\)\s*\{/g;

/** Preprocessor lines, with their continuations, keep boundaries and spacing; elsewhere spacing is removed. */
const squeezeSpacing = (code: string): string =>
  code
    .split(/^([ \t]*#(?:.*\\\n)*.*)$/m)
    .map((part, at) =>
      at % 2 === 1
        ? `\n${part.trim().replace(/\s+/g, ' ')}\n`
        : part.replace(/\s+/g, ' ').replace(/ ?([^\w ]) ?/g, '$1').trim(),
    )
    .join('');

/** One entry per name, in first-seen order; same-named code is joined (R3). */
export function mergeSameNamedFunctions(functions: readonly FunctionRecord[]): FunctionRecord[] {
  const byName = new Map<string, string[]>();
  for (const { name, code } of functions) {
    const parts = byName.get(name);
    if (parts) parts.push(code);
    else byName.set(name, [code]);
  }
  return [...byName].map(([name, parts]) => ({ name, code: parts.join('\n') }));
}

function findBlockEnd(text: string, openBrace: number): number {
  let depth = 0;
  for (let at = openBrace; at < text.length; at += 1) {
    if (text[at] === '{') depth += 1;
    else if (text[at] === '}' && (depth -= 1) === 0) return at + 1;
  }
  return text.length;
}

export function listShaderFunctions(source: string): FunctionRecord[] {
  const text = source.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
  const matches = [...text.matchAll(DEFINITION)];
  // With conditional branches a brace count can close a function early, so each one runs to the next.
  const branched = /^[ \t]*#[ \t]*if/m.test(text);
  const found = matches.map((match, at) => {
    const end = branched ? (matches[at + 1]?.index ?? text.length) : findBlockEnd(text, match.index + match[0].length - 1);
    return { name: match[1]!, code: squeezeSpacing(text.slice(match.index, end)) };
  });
  return mergeSameNamedFunctions(found);
}
