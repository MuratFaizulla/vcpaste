// Typing speed and chunks (pure functions, unit tested).

/**
 * Pauses: `delayMs` between text chunks (sendInputString fallback),
 * `strokeDelayMs` between single key strokes (scan codes).
 */
export const SPEEDS = {
  fast: { delayMs: 15, strokeDelayMs: 4 },
  normal: { delayMs: 60, strokeDelayMs: 12 },
  slow: { delayMs: 200, strokeDelayMs: 40 },
} as const;

export type Speed = keyof typeof SPEEDS;

export const isSpeed = (v: unknown): v is Speed => typeof v === 'string' && Object.hasOwn(SPEEDS, v);

/** Characters per chunk. Long lines are split so the console never gets one huge burst. */
export const CHUNK_SIZE = 32;

/**
 * Splits text into chunks: every line break ends a chunk, longer lines are split into
 * pieces of at most `size` characters (by code point, so no character is cut in half).
 */
export function chunkText(text: string, size = CHUNK_SIZE): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  for (const ch of text) {
    current.push(ch);
    if (ch === '\n' || current.length >= size) {
      chunks.push(current.join(''));
      current = [];
    }
  }
  if (current.length) chunks.push(current.join(''));
  return chunks;
}
