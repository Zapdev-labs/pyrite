const TOKEN_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function randomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let result = "";
  for (const byte of bytes) result += TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length];
  return result;
}
