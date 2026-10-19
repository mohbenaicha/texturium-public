// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { projectHash, settingsHash, watchRoute, type Route } from '../../src/app/router';

const changeHash = (hash: string): void => {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange')); // jsdom fires this late; make it immediate
};

describe('router: watching the address', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('R6 every hash change is reported as a route, and nothing is reported after stopping', () => {
    const seen: Route[] = [];
    const stop = watchRoute(window, (route) => seen.push(route));
    changeHash(projectHash('abc'));
    changeHash(settingsHash('models'));
    stop();
    changeHash(projectHash('later'));
    expect(seen).toEqual([
      { view: 'project', id: 'abc' },
      { view: 'settings', section: 'models' },
    ]);
  });
});
