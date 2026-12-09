/** app/tutorial R1: where the welcome and the agent instructions send people. */
export const WEB_APP_URL = 'https://www.texturium.com';

/** The read-only public mirror repository (specs/app/mirror R8). */
export const GITHUB_URL = 'https://github.com/mohbenaicha/texturium-public';

/** The keys the welcome words file may link to with `[text](key)` (materialgen/tutorial R20). */
export const WELCOME_LINKS: Readonly<Record<string, string>> = { web: WEB_APP_URL, github: GITHUB_URL };
