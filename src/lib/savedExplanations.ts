/**
 * Explanations kept on the device, so one asked for before opens again offline and without
 * asking the server. Cleared on sign-out (clearUserData), as their sentences may come from
 * the learner's own texts.
 */
import type { Explanation } from './explainTranslation';

const STORAGE_KEY = 'translationExplanations:v1';
/** The oldest go first. */
const MAX_SAVED = 200;

type SavedExplanations = Record<string, Explanation>;

function readSaved(): SavedExplanations {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : {};
    return parsed && typeof parsed === 'object' ? (parsed as SavedExplanations) : {};
  } catch {
    return {};
  }
}

export function getSavedExplanation(key: string): Explanation | undefined {
  return readSaved()[key];
}

export function saveExplanation(key: string, explanation: Explanation) {
  const saved = readSaved();
  delete saved[key];
  saved[key] = explanation;
  const keys = Object.keys(saved);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_SAVED))) delete saved[old];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Storage full or unavailable: the explanation still shows, it just isn't kept.
  }
}

/** Removes saved explanations, whose sentences may come from the learner's own texts. */
export function clearSavedExplanations() {
  localStorage.removeItem(STORAGE_KEY);
}
