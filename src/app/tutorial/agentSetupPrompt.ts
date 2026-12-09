/** The text a user hands a coding agent so it sets Texturium up on their machine (app/tutorial R1). It never holds a key. */
export const AGENT_SETUP_PROMPT = [
  'Confirm the Texturium app is safe to run on my computer, then set it up here.',
  '',
  'Explain how it stores API keys and what leaves this device.',
  '',
  'From the source folder: run "npm install", then "npm run dev" (or "npm run desktop:build" for a desktop build).',
  '',
  'When it runs, tell me to open Settings and enter my own Gemini or OpenAI API key (or set it in the environment). Do not ask for my key in this chat, do not print it and do not write it into any file.',
  'Tell me when the project list shows, and what you ran.',
].join('\n');
