/**
 * How text sent for an explanation is counted and keyed. Matches explainWords,
 * normalizeExplainText and normalizeExplainContext in functions/src/shared/explanation.ts.
 */

/** The words of `text` that hold a letter or digit; punctuation alone is not a word. */
export function explainWords(text: string): string[] {
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token));
}

/** The text and sentence as the server keys them: lowercase words without punctuation. */
export function explanationKey(text: string, context: string | undefined): string {
  const normalizedText = explainWords(text.toLowerCase())
    .map((word) => word.replace(/[^\p{L}\p{N}-]+/gu, '').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .join(' ');
  const normalizedContext = (context ?? '').replace(/\s+/g, ' ').trim();
  return `${normalizedText}\n${normalizedContext}`;
}
