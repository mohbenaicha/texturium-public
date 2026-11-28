import { describe, expect, it } from 'vitest';
import { listScriptFunctions } from '../../../scripts/ledger/listScriptFunctions';

const names = (source: string, file = 'a.ts') => listScriptFunctions(source, file).map((f) => f.name);
const codeOf = (source: string, name: string) => listScriptFunctions(source, 'a.ts').find((f) => f.name === name)?.code;

describe('tooling/ledger-check listScriptFunctions', () => {
  it('R1 lists declarations, class members, object members and assigned functions', () => {
    const source = `
      export function plain() {}
      export const arrow = () => 1;
      const expression = function () {};
      class Box { constructor() {} open() {} get size() { return 1; } lid = () => 2; }
      export const api = { run() {}, stop: () => {}, deep: { er() {} } };
    `;
    expect(names(source)).toEqual([
      'plain', 'arrow', 'expression', 'Box.constructor', 'Box.open', 'Box.size', 'Box.lid', 'api.run', 'api.stop', 'api.deep.er',
    ]);
  });

  it('R1 names a function inside a named function outer.inner', () => {
    expect(names('function outer() { const inner = () => 1; function other() {} }')).toEqual(['outer', 'outer.inner', 'outer.other']);
  });

  it('R2 gives an anonymous function to the named function around it', () => {
    expect(names('function total(list: number[]) { return list.map((n) => n * 2); }')).toEqual(['total']);
  });

  it('R2 lists a module-level anonymous function under its variable, else <module>', () => {
    expect(names('export const View = memo(() => null);')).toEqual(['View']);
    expect(names("window.addEventListener('x', () => {});")).toEqual(['<module>']);
    expect(names('export const store = create()((set) => ({ add: () => set(1) }));')).toEqual(['store', 'store.add']);
  });

  it('R1 names unheld object members, this assignments and default exports', () => {
    expect(names('register({ run() {} });')).toEqual(['run']);
    expect(names('function setUp(this: any) { this.go = () => 1; }')).toEqual(['setUp', 'setUp.go']);
    expect(names('export default function () {}')).toEqual(['default']);
    expect(names('export default () => 1;')).toEqual(['default']);
  });

  it('R1 names functions and objects wrapped in parentheses, as or satisfies', () => {
    const source = 'const a = (() => 1) as Run; const api = ({ run() {} }) satisfies Api; const b = ((() => 2));';
    expect(names(source)).toEqual(['a', 'api.run', 'b']);
  });

  it('R5 gives different shader code when only an interpolated name differs', () => {
    const shader = (hole: string) => codeOf(`const F = \`float f(){return \${${hole}};}\`;`, 'F.f');
    expect(shader('A')).not.toBe(shader('B'));
  });

  it('R5 tells apart holes that differ only in punctuation, but not in layout', () => {
    const shader = (hole: string) => codeOf(`const F = \`float f(){return \${${hole}};}\`;`, 'F.f');
    expect(shader('a+b')).not.toBe(shader('a-b'));
    expect(shader('g(1.5)')).not.toBe(shader('g(1,5)'));
    expect(shader('g(a,\n  b)')).toBe(shader('g(a, b)'));
  });

  it('R5 lists a shader function whose type is partly a hole', () => {
    expect(names('const F = `vec${n} f(){return x;}`;')).toEqual(['F.f']);
  });

  it('R6 counts whitespace inside a literal, but not its line endings', () => {
    const code = (literal: string) => codeOf(`function a() { return \`${literal}\`; }`, 'a');
    expect(code('x\ny')).not.toBe(code('x y'));
    expect(code('x\r\ny')).toBe(code('x\ny'));
  });

  it('R2 reads tsx', () => {
    expect(names('export function Panel() { return <button onClick={() => 1}>go</button>; }', 'a.tsx')).toEqual(['Panel']);
  });

  it('R3 merges an accessor pair into one entry', () => {
    expect(names('class A { get v() { return 1; } set v(x: number) {} }')).toEqual(['A.v']);
  });

  it('R4 changes only the inner code when the inner function changes', () => {
    const before = 'function outer() { const inner = () => 1; return inner(); }';
    const after = 'function outer() { const inner = () => 2; return inner(); }';
    expect(codeOf(after, 'outer')).toBe(codeOf(before, 'outer'));
    expect(codeOf(after, 'outer.inner')).not.toBe(codeOf(before, 'outer.inner'));
  });

  it('R6 gives the same code for comment, spacing and line-ending changes', () => {
    const before = 'function a(x: number) { return x + 1; }';
    const after = '/** doc */\r\nfunction a( x: number ) {\r\n  // why\r\n  return x + 1;\r\n}';
    expect(codeOf(after, 'a')).toBe(codeOf(before, 'a'));
  });

  it('R5 lists shader functions held in literals, named after the variable', () => {
    const source = 'export const FRAG = `float k(float a){return a;}\\n${HEAD}\\nvoid main(){}`;\nexport const VERT = "void main(){}";';
    expect(names(source)).toEqual(['FRAG.k', 'FRAG.main', 'VERT.main']);
  });
});
