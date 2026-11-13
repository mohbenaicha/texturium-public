/** Deploy R3: the process environment with a step's overrides applied, matching names ignoring case; an override of undefined removes the variable. */
export function mergeStepEnv(processEnv: Record<string, string | undefined>, overrides: Record<string, string | undefined> | undefined): Record<string, string | undefined> {
  if (overrides === undefined) return { ...processEnv };
  const overriddenNames = new Set(Object.keys(overrides).map((name) => name.toUpperCase()));
  const kept = Object.fromEntries(Object.entries(processEnv).filter(([name]) => !overriddenNames.has(name.toUpperCase())));
  const applied = Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined));
  return { ...kept, ...applied };
}
