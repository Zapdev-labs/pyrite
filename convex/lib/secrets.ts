const encoder = new TextEncoder();

/**
 * Compare two secret strings without short-circuiting on the first mismatch.
 * Leaks only the length difference, which is not secret for shared tokens.
 */
export function secretsEqual(provided: string, expected: string): boolean {
  const providedBytes = encoder.encode(provided);
  const expectedBytes = encoder.encode(expected);
  const length = Math.max(providedBytes.length, expectedBytes.length);
  let diff = providedBytes.length ^ expectedBytes.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (providedBytes[index] ?? 0) ^ (expectedBytes[index] ?? 0);
  }
  return diff === 0;
}
