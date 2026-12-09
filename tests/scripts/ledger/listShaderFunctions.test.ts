import { describe, expect, it } from 'vitest';
import { listShaderFunctions, mergeSameNamedFunctions } from '../../../scripts/ledger/listShaderFunctions';

const SHADER = `
#define COUNT 6
uniform float uHalf[COUNT];
struct Hit { vec2 uv; };
// float commented(float a) { return a; }
float edge(float r) { if (r > 0.0) { return r; } return 0.0; }
Hit project(int i, vec3 world) {
  Hit h;
  for (int k = 0; k < COUNT; k++) { h.uv += world.xy; }
  return h;
}
void main() { gl_FragColor = vec4(edge(1.0)); }
`;
const codeOf = (source: string, name: string) => listShaderFunctions(source).find((f) => f.name === name)?.code;

describe('tooling/ledger-check R5 listShaderFunctions', () => {
  it('R5 lists top-level definitions only, not statements, comments or structs', () => {
    expect(listShaderFunctions(SHADER).map((f) => f.name)).toEqual(['edge', 'project', 'main']);
  });

  it('R5 gives the same code for comment and spacing changes, and different code for a real change', () => {
    const plain = codeOf('float a(float x){return x+1.0;}', 'a');
    expect(codeOf('float a(float x) {\r\n  // note\r\n  return x + 1.0; /* n */\r\n}', 'a')).toBe(plain);
    expect(codeOf('float a(float x){return x+2.0;}', 'a')).not.toBe(plain);
  });

  it('R5 ignores text that only looks like a block, such as a style rule', () => {
    expect(listShaderFunctions('@media screen and (max-width: 600px) { a { color: red } }')).toEqual([]);
    expect(listShaderFunctions('hello world () { }')).toEqual([]);
  });

  it('R5 still lists functions when preprocessor branches leave braces unbalanced', () => {
    const source = '#ifdef A\nvoid a(){\n#else\nvoid b(){\n#endif\n}\nvoid c(){}';
    expect(listShaderFunctions(source).map((f) => f.name)).toEqual(['a', 'b', 'c']);
  });

  it('R5 lists a function returning an array', () => {
    expect(listShaderFunctions('float[2] pair(){ return float[2](1.0, 2.0); }').map((f) => f.name)).toEqual(['pair']);
  });

  it('R6 counts where a preprocessor line ends', () => {
    const split = codeOf('void a(){\n#define K\n  run();\n}', 'a');
    expect(codeOf('void a(){\n#define K run();\n}', 'a')).not.toBe(split);
    expect(codeOf('void a() {\r\n  #define  K\r\n  run();\r\n}', 'a')).toBe(split);
  });

  it('R6 counts what a continued preprocessor line holds', () => {
    const inside = codeOf('void a(){\n#define K \\\n  x(); \\\n  z();\n}', 'a');
    expect(codeOf('void a(){\n#define K \\\n  x(); \\\n\n  z();\n}', 'a')).not.toBe(inside);
  });

  it('R5 keeps the whole body when preprocessor branches each close it', () => {
    const body = (last: string) => `void a(){\n#ifdef A\n  x(); }\n#else\n  ${last}(); }\n#endif\nvoid b(){}`;
    expect(codeOf(body('y'), 'a')).not.toBe(codeOf(body('w'), 'a'));
    expect(codeOf(body('y'), 'b')).toBe(codeOf(body('w'), 'b'));
  });

  it('R3 joins same-named entries in first-seen order', () => {
    const merged = mergeSameNamedFunctions([{ name: 'b', code: '1' }, { name: 'a', code: '2' }, { name: 'b', code: '3' }]);
    expect(merged).toEqual([{ name: 'b', code: '1\n3' }, { name: 'a', code: '2' }]);
  });

  it('R3 merges overloads into one entry', () => {
    const found = listShaderFunctions('float f(float a){return a;}\nfloat f(vec2 a){return a.x;}');
    expect(found.map((f) => f.name)).toEqual(['f']);
    expect(found[0]!.code).toContain('vec2');
  });
});
