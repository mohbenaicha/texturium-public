import { register } from 'node:module';

// Lets a script import app modules whose shared index also pulls in a stylesheet: the stylesheet loads as an empty module.
register('./cssStubHooks.mjs', import.meta.url);
