import type { CustomItemBase } from './customItems';
import type { CardAudioFields } from './audio';

export type PartOfSpeech =
  | 'noun'
  | 'verb'
  | 'adjective'
  | 'adverb'
  | 'pronoun'
  | 'preposition'
  | 'conjunction'
  | 'particle'
  | 'numeral'
  | 'proper noun';

export type NounGender = 'masculine' | 'feminine' | 'neuter';

export const PARTS_OF_SPEECH: PartOfSpeech[] = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'pronoun',
  'preposition',
  'conjunction',
  'particle',
  'numeral',
  'proper noun',
];

export const NOUN_GENDERS: NounGender[] = ['masculine', 'feminine', 'neuter'];

export type VocabularyWordId = number | string;

export interface ExampleSentence {
  id?: string;
  polish: string;
  english: string;
}

export interface VocabularyWord extends CardAudioFields {
  id: VocabularyWordId;
  polish: string;
  english: string;
  partOfSpeech?: PartOfSpeech;
  gender?: NounGender;
  notes?: string;
  examples?: ExampleSentence[];
  isCustom?: boolean;
  audioUrl?: string;
  /** Set once a verb card's aspect pair was looked for, so the server doesn't look again. */
  aspectPairChecked?: boolean;
  /** Set when an admin chose to leave the word without example sentences. */
  examplesSkipped?: boolean;
}

export interface CustomVocabularyWord extends CustomItemBase {
  polish: string;
  english: string;
  partOfSpeech?: PartOfSpeech;
  gender?: NounGender;
  notes?: string;
  examples?: ExampleSentence[];
  audioUrl?: string;
  /** Set once a verb card's aspect pair was looked for, so the server doesn't look again. */
  aspectPairChecked?: boolean;
  /** Set when an admin chose to leave the word without example sentences. */
  examplesSkipped?: boolean;
}

import type {
  CardReviewData,
  ReviewDataStore,
  ReviewSettings,
  TranslationDirection,
} from './common';

export interface VocabularyCardReviewData extends CardReviewData {
  wordId: VocabularyWordId;
  /** When the learner asked to study this word next; such unseen words come before other new words. */
  prioritizedAt?: number;
}

export type VocabularyReviewDataStore = ReviewDataStore<VocabularyCardReviewData, VocabularyWordId>;

export interface VocabularySessionCard {
  word: VocabularyWord;
  reviewData: VocabularyCardReviewData;
  isNew: boolean;
}

export type VocabularyDirectionSettings = ReviewSettings;

export type VocabularySettings = Record<TranslationDirection, VocabularyDirectionSettings>;

export const DEFAULT_VOCABULARY_SETTINGS: VocabularySettings = {
  'pl-to-en': { newCardsPerDay: 10 },
  'en-to-pl': { newCardsPerDay: 10 },
};
