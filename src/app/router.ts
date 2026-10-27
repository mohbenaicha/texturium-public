import { isSafeProjectId } from '../projects/storage/BlobStore';

export const SETTINGS_SECTIONS = ['api-keys', 'models', 'viewport', 'shortcuts', 'storage'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type Route = { view: 'list' } | { view: 'project'; id: string } | { view: 'settings'; section: SettingsSection };

export const listHash = (): string => '#/projects';
export const projectHash = (id: string): string => `#/p/${encodeURIComponent(id)}`;
export const settingsHash = (section: SettingsSection): string => `#/settings/${section}`;

const LIST: Route = { view: 'list' };

function decodePart(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null; // bad percent-encoding
  }
}

function decodeProjectId(part: string): string | null {
  const id = decodePart(part);
  return id !== null && isSafeProjectId(id) ? id : null;
}

export type AddressKind = 'start' | 'list' | 'project' | 'settings' | 'unknown';

function splitAddress(hash: string): string[] | null {
  const path = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!path.startsWith('/')) return path === '' ? [''] : null;
  return path.slice(1).replace(/\/$/, '').split('/');
}

/** What an address is: the bare start address, one of the three views, or something the app cannot use. */
export function classifyAddress(hash: string): AddressKind {
  const parts = splitAddress(hash);
  if (parts === null) return 'unknown';
  if (parts.length === 1 && parts[0] === '') return 'start';
  if (parts[0] === 'projects' && parts.length === 1) return 'list';
  if (parts[0] === 'p' && parts.length === 2) return decodeProjectId(parts[1] ?? '') === null ? 'unknown' : 'project';
  if (parts[0] === 'settings' && parts.length <= 2) return decodePart(parts[1] ?? '') === null ? 'unknown' : 'settings';
  return 'unknown';
}

/** The route an address stands for; anything it cannot read is the list. */
export function parseHash(hash: string): Route {
  const parts = splitAddress(hash);
  if (parts === null) return LIST;
  if (parts[0] === 'p' && parts.length === 2) {
    const id = decodeProjectId(parts[1] ?? '');
    return id === null ? LIST : { view: 'project', id };
  }
  if (parts[0] === 'settings' && parts.length <= 2) {
    const name = decodePart(parts[1] ?? '');
    if (name === null) return LIST;
    const section = SETTINGS_SECTIONS.find((known) => known === name);
    return { view: 'settings', section: section ?? 'api-keys' };
  }
  return LIST;
}

/** Reports the route each time the address hash changes; returns a function that stops reporting. */
export function watchRoute(target: Pick<Window, 'location' | 'addEventListener' | 'removeEventListener'>, onRoute: (route: Route) => void): () => void {
  const listener = (): void => onRoute(parseHash(target.location.hash));
  target.addEventListener('hashchange', listener);
  return () => target.removeEventListener('hashchange', listener);
}
