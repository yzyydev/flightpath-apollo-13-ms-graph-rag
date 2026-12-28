// The browser and the private image use the same fixed set of example questions.
import { events } from "../src/timeline/events.ts";
import { methodQuestions, suggestions } from "../src/explorer/questions.ts";

const prompts = new Set([
  ...suggestions.map(({ q }) => q),
  ...Object.values(methodQuestions),
  ...events.map(({ question }) => question),
]);
process.stdout.write(JSON.stringify([...prompts]));
