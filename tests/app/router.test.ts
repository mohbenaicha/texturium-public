import { describe, expect, it } from 'vitest';
import { listHash, parseHash, projectHash, settingsHash, SETTINGS_SECTIONS } from '../../src/app/router';

describe('router: hashes and routes', () => {
  it('R6 the list, a project and each settings section parse back from the hash built for them', () => {
    expect(parseHash(listHash())).toEqual({ view: 'list' });
    expect(parseHash(projectHash('3f0b2f6e-8c2a-4a57-9a43-0d6f3b1f7a11'))).toEqual({ view: 'project', id: '3f0b2f6e-8c2a-4a57-9a43-0d6f3b1f7a11' });
    for (const section of SETTINGS_SECTIONS) expect(parseHash(settingsHash(section))).toEqual({ view: 'settings', section });
  });

  it('R6 the hashes look like #/, #/p/<id> and #/settings/<section>', () => {
    expect(listHash()).toBe('#/');
    expect(projectHash('abc')).toBe('#/p/abc');
    expect(settingsHash('storage')).toBe('#/settings/storage');
    expect(SETTINGS_SECTIONS).toEqual(['api-keys', 'models', 'viewport', 'shortcuts', 'storage']);
  });

  it('R6 a project id with spaces or symbols survives the round trip', () => {
    const id = 'my project #1 & more';
    expect(projectHash(id)).not.toContain(' ');
    expect(parseHash(projectHash(id))).toEqual({ view: 'project', id });
  });

  it('R6 parsing works with or without the leading #', () => {
    expect(parseHash('/p/abc')).toEqual({ view: 'project', id: 'abc' });
    expect(parseHash('#/p/abc/')).toEqual({ view: 'project', id: 'abc' });
  });

  it('R6 anything unreadable is the list', () => {
    for (const hash of ['', '#', '#/', '#/nonsense', '#/p', '#/p/', '#/p//x', '#/p/%E0%A4%A', '#/p/..', '#/p/a%2Fb', '#/p/a/b', '#/projects/abc', 'p/abc']) {
      expect(parseHash(hash), hash).toEqual({ view: 'list' });
    }
  });

  it('R6 settings with no section or an unknown one open the first section', () => {
    for (const hash of ['#/settings', '#/settings/', '#/settings/bogus']) expect(parseHash(hash), hash).toEqual({ view: 'settings', section: 'api-keys' });
  });

  it('R6 a settings address with bad percent-encoding is unreadable and opens the list', () => {
    for (const hash of ['#/settings/%E0%A4%A', '#/settings/%']) expect(parseHash(hash), hash).toEqual({ view: 'list' });
  });

  it('R6 a percent-encoded settings section name still opens that section', () => {
    expect(parseHash('#/settings/api%2Dkeys')).toEqual({ view: 'settings', section: 'api-keys' });
  });
});
