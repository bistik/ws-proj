/**
 * Shared array helpers of this API.
 */

// Split one array into chunks of the given size.
export function chunk<T>(rows: T[], size: number): T[][] {
  // A size below 1 never advances the loop.
  if (size < 1) {
    throw new Error("The chunk size must be at least 1");
  }
  const chunks: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size));
  }
  return chunks;
}
