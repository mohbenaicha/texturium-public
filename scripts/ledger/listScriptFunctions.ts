// TypeScript or JavaScript text to its functions, with the shaders its literals hold (tooling/ledger-check R1-R5).
import ts from 'typescript';
import { listShaderFunctions, mergeSameNamedFunctions, type FunctionRecord } from './listShaderFunctions.ts';

interface Scope {
  /** Names that qualify what is found here. */
  path: readonly string[];
  /** The listed function around this point, if any. */
  owner: string | null;
  /** The variable or property holding the code here. */
  holder: string | null;
}

type Found = { name: string; node: ts.Node } | FunctionRecord;

const isFunctionWithBody = (node: ts.Node): node is ts.FunctionLikeDeclaration =>
  ts.isFunctionLike(node) && 'body' in node && node.body !== undefined;

const isNameHolder = (node: ts.Node): node is ts.VariableDeclaration | ts.PropertyDeclaration | ts.PropertyAssignment =>
  ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node);

const isWrapper = (node: ts.Node): node is ts.ParenthesizedExpression | ts.AsExpression | ts.SatisfiesExpression =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node);

/** The name a function carries itself or gets from what it is assigned to; null when anonymous. */
function readDeclaredName(node: ts.FunctionLikeDeclaration): string | null {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  if (node.name) return node.name.getText();
  if (ts.isFunctionDeclaration(node)) return 'default';
  let parent: ts.Node = node.parent;
  while (isWrapper(parent)) parent = parent.parent;
  if (isNameHolder(parent)) return parent.name.getText();
  if (ts.isExportAssignment(parent)) return 'default';
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return ts.isPropertyAccessExpression(parent.left) ? parent.left.name.text : parent.left.getText();
  }
  return null;
}

/** The segment a class, or a variable or property holding an object or class, adds to the names inside it. */
function readContainerName(node: ts.Node): string | null {
  if (ts.isClassDeclaration(node)) return node.name?.text ?? 'default';
  if (!isNameHolder(node) || !node.initializer) return null;
  let value: ts.Expression = node.initializer;
  while (isWrapper(value)) value = value.expression;
  return ts.isObjectLiteralExpression(value) || ts.isClassExpression(value) ? node.name.getText() : null;
}

function readLiteralText(node: ts.Node, file: ts.SourceFile): string | null {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return null;
  // Each hole becomes one word spelling its tokens exactly, so no two different holes read alike.
  const spans = node.templateSpans.map((span) => {
    const tokens = readOwnCode(span.expression, new Set(), file);
    return tokens.replace(/\W/g, (char) => `_${char.charCodeAt(0)}_`) + span.literal.text;
  });
  return node.head.text + spans.join('');
}

function findFunctions(file: ts.SourceFile): Found[] {
  const found: Found[] = [];
  const visit = (node: ts.Node, outer: Scope): void => {
    let scope = outer;
    if (isNameHolder(node)) scope = { ...scope, holder: node.name.getText() };
    const container = readContainerName(node);
    if (container !== null) scope = { ...scope, path: [...scope.path, container] };
    if (isFunctionWithBody(node)) {
      const own = readDeclaredName(node) ?? (scope.owner === null ? (scope.holder ?? '<module>') : null);
      if (own !== null) {
        const path = [...scope.path, own];
        scope = { path, owner: path.join('.'), holder: null };
        found.push({ name: path.join('.'), node });
      }
    }
    const literal = readLiteralText(node, file);
    if (literal !== null) {
      const prefix = container === null && scope.holder !== null ? [...scope.path, scope.holder] : scope.path;
      for (const shader of listShaderFunctions(literal)) {
        found.push({ name: [...prefix, shader.name].join('.'), code: shader.code });
      }
    }
    ts.forEachChild(node, (child) => visit(child, scope));
  };
  visit(file, { path: [], owner: null, holder: null });
  return found;
}

/** The function's tokens, so comments and layout do not count; functions listed on their own are left out (R4). */
function readOwnCode(root: ts.Node, listed: ReadonlySet<ts.Node>, file: ts.SourceFile): string {
  const tokens: string[] = [];
  const collect = (node: ts.Node): void => {
    if (node !== root && listed.has(node)) {
      tokens.push('§');
      return;
    }
    if (ts.isJsxText(node)) {
      if (!node.containsOnlyTriviaWhiteSpaces) tokens.push(node.text.replace(/\s+/g, ' ').trim());
      return;
    }
    const children = node.getChildren(file).filter((child) => !ts.isJSDoc(child));
    if (children.length > 0) {
      children.forEach(collect);
      return;
    }
    // Only literal tokens hold whitespace, and there it is part of the code.
    const text = node.getText(file).replace(/\r\n/g, '\n');
    if (text !== '') tokens.push(text);
  };
  collect(root);
  return tokens.join(' ');
}

export function listScriptFunctions(source: string, fileName: string): FunctionRecord[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found = findFunctions(file);
  const listed = new Set(found.flatMap((entry) => ('node' in entry ? [entry.node] : [])));
  return mergeSameNamedFunctions(
    found.map((entry) => ('node' in entry ? { name: entry.name, code: readOwnCode(entry.node, listed, file) } : entry)),
  );
}
