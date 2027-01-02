import { useMemo } from 'react';
import { useConjugation, useDeclension, useSentences, useVocabulary } from './useReviewData';
import type { Verb } from '../types/conjugation';

const TENSES = ['present', 'past', 'future', 'imperative', 'conditional'] as const;

const verbAudioUrls = ({ infinitiveAudioUrl, conjugations }: Verb) => [
  infinitiveAudioUrl,
  ...TENSES.flatMap((tense) => Object.values(conjugations[tense] ?? {}).map((f) => f?.audioUrl)),
];

/** The audio of every card the learner has: the built-in ones and their own. */
export function useCardAudioUrls(): string[] {
  const { sentences } = useSentences();
  const { words } = useVocabulary();
  const { cards } = useDeclension();
  const { verbs } = useConjugation();

  return useMemo(() => {
    const urls = [
      ...[...sentences, ...words, ...cards].map((card) => card.audioUrl),
      ...verbs.flatMap(verbAudioUrls),
    ];
    return [...new Set(urls.filter((url): url is string => !!url))];
  }, [sentences, words, cards, verbs]);
}
