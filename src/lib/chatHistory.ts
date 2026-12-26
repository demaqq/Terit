export interface ChatTurn {
  role: string;
  content: string;
}

// Kept under the server's limits (server/apiRouter.ts): 20 messages, 8,000 characters each,
// 40,000 for the whole conversation and 40,000 for the stock context.
const MAX_TURNS = 20;
const MAX_TURN_CHARS = 8_000;
const MAX_TOTAL_CHARS = 36_000;
export const MAX_CONTEXT_CHARS = 38_000;

/** The most recent part of a conversation that the server will accept, oldest turns dropped first. */
export function trimHistory(turns: ChatTurn[]): ChatTurn[] {
  const kept = turns
    .filter((m) => m.content)
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_TURN_CHARS) }));
  while (kept.length > 1 && JSON.stringify(kept).length > MAX_TOTAL_CHARS) kept.shift();
  // A conversation has to open with the user's side.
  while (kept.length > 1 && kept[0].role !== 'user') kept.shift();
  return kept;
}
