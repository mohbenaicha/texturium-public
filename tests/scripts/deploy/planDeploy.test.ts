import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planDeploy } from '../../../scripts/deploy/planDeploy';

const repo = path.resolve('/repo');
const credentials = { CLOUDFLARE_API_TOKEN_PT: 'secret-token-value', CLOUDFLARE_ACCOUNT_ID_PT: 'account-id-value' };

function stepsFor(app: 'projection' | 'material') {
  const plan = planDeploy(app, repo, credentials);
  if (!plan.ok) throw new Error(plan.message);
  return plan.steps;
}

describe('the deploy plan (deploy R1, R2)', () => {
  it('R1 runs the type check, the web build and the upload, in that order', () => {
    expect(stepsFor('projection').map((step) => step.name)).toEqual(['typecheck', 'web projection', 'upload texturium']);
  });

  it('R1 builds no exe', () => {
    for (const app of ['projection', 'material'] as const) {
      expect(stepsFor(app).some((step) => step.kind === 'copy' || step.name.startsWith('exe'))).toBe(false);
    }
  });

  it('R2 projection goes to the texturium project from builds/web/projection on branch main', () => {
    const upload = stepsFor('projection').at(-1);
    expect(upload?.kind).toBe('run');
    const args = upload?.kind === 'run' ? upload.args : [];
    expect(args).toEqual(expect.arrayContaining(['pages', 'deploy', path.join(repo, 'builds', 'web', 'projection'), '--project-name', 'texturium', '--branch', 'main']));
  });

  it('R2 material goes to the pbrtopia project from builds/web/material on branch main', () => {
    const upload = stepsFor('material').at(-1);
    const args = upload?.kind === 'run' ? upload.args : [];
    expect(args).toEqual(expect.arrayContaining(['pages', 'deploy', path.join(repo, 'builds', 'web', 'material'), '--project-name', 'pbrtopia', '--branch', 'main']));
  });

  it('R2 material builds with its own Vite config', () => {
    const build = stepsFor('material')[1];
    const args = build?.kind === 'run' ? build.args : [];
    expect(args.join(' ')).toContain(path.join('src', 'materialgen', 'entry', 'vite.config.ts'));
  });
});

describe('the credentials (deploy R3)', () => {
  it('R3 passes the suffixed variables to Wrangler under its own names', () => {
    const upload = stepsFor('projection')[2];
    const env = upload?.kind === 'run' ? upload.env : undefined;
    expect(env).toMatchObject({ CLOUDFLARE_API_TOKEN: 'secret-token-value', CLOUDFLARE_ACCOUNT_ID: 'account-id-value' });
  });

  it('R3 removes any other Cloudflare login so Wrangler uses the token', () => {
    for (const step of stepsFor('material').slice(2)) { // the Wrangler step
      const env = step.kind === 'run' ? step.env : {};
      for (const name of ['CF_API_KEY', 'CF_EMAIL', 'CF_ACCOUNT_ID', 'CLOUDFLARE_API_KEY', 'CLOUDFLARE_EMAIL']) {
        expect(env).toHaveProperty(name, undefined);
      }
    }
  });

  it('R3 stops and names the missing token variable', () => {
    const plan = planDeploy('projection', repo, { CLOUDFLARE_ACCOUNT_ID_PT: 'account-id-value' });
    expect(plan.ok).toBe(false);
    expect(plan.ok ? '' : plan.message).toContain('CLOUDFLARE_API_TOKEN_PT');
  });

  it('R3 stops and names the missing account variable', () => {
    const plan = planDeploy('material', repo, { CLOUDFLARE_API_TOKEN_PT: 'secret-token-value' });
    expect(plan.ok).toBe(false);
    expect(plan.ok ? '' : plan.message).toContain('CLOUDFLARE_ACCOUNT_ID_PT');
  });

  it('R3 treats an empty value as missing and never puts a value in the message', () => {
    const plan = planDeploy('projection', repo, { CLOUDFLARE_API_TOKEN_PT: '', CLOUDFLARE_ACCOUNT_ID_PT: 'account-id-value' });
    expect(plan.ok).toBe(false);
    expect(plan.ok ? '' : plan.message).not.toContain('account-id-value');
  });
});

describe('the project (deploy R4)', () => {
  it('R4 the plan never creates a Pages project', () => {
    for (const app of ['projection', 'material'] as const) {
      expect(stepsFor(app).some((step) => step.kind === 'run' && step.args.includes('create'))).toBe(false);
    }
  });
});
