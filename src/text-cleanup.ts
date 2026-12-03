export function cleanTranscript(text: string): string {
  const normalized = text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1");

  return normalized.replace(
    /(^|[.!?]["'”’)\]}]*\s+)(["'“‘([{]*)(\p{L})/gu,
    (_match, boundary: string, opening: string, letter: string) =>
      `${boundary}${opening}${letter.toUpperCase()}`,
  );
}
