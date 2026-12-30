import type { ConversationLevel, LearnerForms } from './conversation';

export type TranscriptFontSize = 'small' | 'medium' | 'large';

export interface AppSettings {
  autoPlayAudio: boolean;
  hidePolishText: boolean;
  /** Whether to say English → Polish sentence answers aloud before seeing them. */
  speakFirst: boolean;
  conversationLevel: ConversationLevel;
  /** Unset until the learner has chosen, before their first conversation. */
  conversationForms?: LearnerForms;
  /** How fast conversation lines are played; 1 is normal. */
  conversationSpeed: number;
  dashboardOrder?: string[];
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  autoPlayAudio: false,
  hidePolishText: false,
  speakFirst: false,
  conversationLevel: 'A1',
  conversationSpeed: 1,
};
