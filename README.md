# Polingu

A comprehensive Polish language learning app built around spaced repetition. Drill declensions and conjugations, build vocabulary, translate sentences, read your own texts and PDFs with tap-to-translate, and reinforce everything with synced audio and passive listening—all backed by an intelligent review system that optimizes your study time.

## Features

### Spaced Repetition Modules

Five learning modules are scheduled with the [FSRS](https://github.com/open-spaced-repetition/ts-fsrs) algorithm (the same scheduler used by Anki). After revealing an answer, rate your recall—**Again**, **Hard**, **Good**, or **Easy**—and each card is scheduled at its optimal next interval.

- **Declension** — Master Polish noun and pronoun declensions across all 7 cases (Nominative, Genitive, Dative, Accusative, Instrumental, Locative, Vocative) with fill-in-the-blank flashcards showing case, gender, and number.
- **Vocabulary** — Learn common Polish words with example sentences, parts of speech, gender, and audio.
- **Sentences** — Practice translating complete Polish sentences with word-by-word annotations, organized by CEFR level (A1–C2).
- **Conjugation** — Drill Polish verb forms across tenses, persons, numbers, and aspects, with filtering by tense, person, number, aspect, verb class, and gender.
- **Aspect Pairs** — Learn perfective/imperfective verb pairs, with conjugation reference built in.

### Bidirectional Learning

Vocabulary, sentences, and conjugation each support two practice directions, with separate review progress tracked per direction:

- **Recognition** (Polish → English) — See Polish, produce English
- **Production** (English → Polish) — See English, produce Polish

### Flexible Study Options

- **Practice Mode** — Drill cards without affecting SRS progress
- **Practice Ahead** — Review cards before they're due
- **Learn Extra** — Add more new cards beyond your daily limit
- **Card history** — Step back through rated cards to reassess them
- Configurable daily new-card limit per module and direction

### Smart Filtering

- Filter declension cards by case, gender, and number
- Filter conjugation cards by tense, person, number, aspect, verb class, and gender
- Filter sentences by CEFR level (A1–C2)
- Filters affect new cards while due reviews always appear

### Audio

- **Card audio** — Most built-in cards include Polish text-to-speech, with optional auto-play and an "audio-only" mode that hides the Polish text
- **Audio Library** — Upload your own audio files or generate audio from pasted text; tracks are transcribed automatically into timestamped segments
- **Audio Player** — Karaoke-style player that highlights the transcript at the segment and word level as it plays, with adjustable speed, track navigation, and font size
- **Offline audio** — All card audio is kept on the device for offline study, downloaded in the background except on mobile data

### Passive Listening

A dedicated listening mode turns your sentence, vocabulary, or declension decks into passive audio sessions. Choose an ordering (random, due-first, practice-ahead, learned-only, or recently-added), configure separate playback settings for learned vs. unfamiliar cards, and keep listening via a mini player that persists across the app. Listening is purely for reinforcement and does not affect SRS progress.

### Conversation

Speak Polish aloud with an AI partner. Pick a situation (a café, the doctor's, a chat with a friend) or type what your last lesson was about, and choose the level your partner speaks at.

- **At your own pace** — Tap to talk, take as long as you need, tap to send. Nothing listens in between
- **Listen first** — The partner answers aloud. The text, and then the English, stay hidden until you ask, and any line can be replayed or slowed down
- **When a word is missing** — Say it in English, or ask "How do I say…?" and hear the Polish
- **Recap** — Your partner never corrects you. The recap afterwards shows up to five things a Polish speaker would say differently, and saves the ones you want to your sentences, as they are or edited first
- Your partner also uses words you've been reviewing, where they fit
- Neither the recordings nor the conversation is stored

In English → Polish sentence reviews, the microphone button on the card turns on **speak first**: say your answer, then hear it next to the card's audio. Those recordings stay on your device.

### Reader & Library

Paste plain text or upload PDF books to your library and read them in-app. Text books render as continuous, responsive HTML with adjustable font size and are cached for offline reading; PDFs are rendered with `pdfjs-dist`. Tap any word or drag-select a phrase to translate it, save bookmarks, and pick up where you left off—reading progress is saved per book.

### Consonant Driller

A quick, session-based drill (no SRS) for classifying Polish consonants as hard or soft, either by consonant or within example words.

### Interactive Word Translations

- **Tap any word** to see its English translation, lemma, and grammar info
- **Drag-select phrases** to get contextual translations
- Save any word or phrase straight to your custom vocabulary or sentences
- Translations are cached to minimize API calls

### Built-in Translator

Access the English ↔ Polish translator from the bottom menu to look up words and phrases outside of flashcard sessions, and save results directly into your decks.

### Reference Cheat Sheets

Quick-access reference materials from the bottom menu:

- **Declension endings** — Complete tables for masculine, feminine, and neuter nouns
- **Conjugation** — Verb conjugation reference
- **Consonants** — Soft, hard, and hardened consonant categories
- **Y/I rules** — When to use Y vs I in Polish spelling

### Custom Content

Add your own learning material alongside the built-in content:

- Create custom vocabulary, declension cards, and sentences
- Manage them in dedicated pages (`My Vocabulary`, `My Declensions`, `My Sentences`) with search and filtering
- Custom items have no audio, except for admins, whose items get audio generated automatically (a cost limit: learners can't trigger card text-to-speech)
- Duplicate detection lets you re-prioritize an existing card instead of adding a copy

### Progress

- **Dashboard** — Learned, total, and due counts per module, with reorderable feature cards

### Accounts & Cloud Sync

- **Guest mode** — Use the app and study built-in content without signing in
- **Google sign-in** — Sync review progress, custom content, and settings across devices via Firebase
- Works offline with automatic background sync when you reconnect
- **Your data** — Learners email to download or delete their data; an admin runs the request from Settings (by email or user ID). The privacy policy and terms are at `/privacy` and `/terms`

### Offline-First (PWA)

Polingu is an installable Progressive Web App:

- Install to your home screen and use it like a native app
- Built-in content is cached in IndexedDB (via Dexie) for offline access
- A service worker precaches the app shell and plays audio kept on the device
- A connection that carries nothing (a VPN without signal, a Wi-Fi sign-in page) counts as offline too, as the app checks that its own host answers
- While offline a small cloud shows in the header, and anything that needs a connection is greyed out
- User data is written locally first and synced to Firestore when online

### Admin Tooling

For users with the admin role:

- **Content manager** — CRUD for system vocabulary, declensions, sentences, and verbs
- **Sentence generator** — AI-assisted sentence generation, curriculum discovery, and tagging
- **Missing sentences** — Drafts example sentences for the vocabulary words that have none; a word can also be skipped permanently
- **System audio** — Generate shared audio tracks from text, and edit transcript segments

## Getting Started

```bash
# Install dependencies
npm install

# Start development server
npm start

# Build for production
npm run build
```

## Phone preview with Google sign-in and live reload

1. Create a free [ngrok account](https://dashboard.ngrok.com/signup) and install the
   [ngrok CLI](https://ngrok.com/download) (`brew install ngrok` on macOS).
2. Copy `.env.phone.example` to `.env.phone.local`. Fill in `NGROK_AUTHTOKEN` from
   [Your Authtoken](https://dashboard.ngrok.com/get-started/your-authtoken) and
   `NGROK_DOMAIN` with your assigned hostname from [Domains](https://dashboard.ngrok.com/domains).
   Use only the hostname, without `https://` or a path. The local file is ignored by Git;
   keep the token out of chat and never prefix it with `VITE_`.
3. In Firebase Console → Authentication → Settings → Authorized domains, add that
   exact hostname to the `polish-declension` project. Keep the existing `authDomain`.
4. Stop any development server using port 5173, then run `npm run start:phone`.
5. Open the printed HTTPS URL on your phone. Changes update through Vite's live reload.
   Keep the Mac awake and the command running; press Ctrl+C to stop both services.

This serves your local development app through a public ngrok URL while the command
is running. Firebase sign-in still uses the project's real backend and saved data.
The local Vite server listens only on loopback, and only the configured tunnel
hostname is added to its allowed hosts. The phone command uses an isolated Vite 8
runtime with experimental bundled development mode and React Fast Refresh, reducing
the number of separate files fetched through the tunnel. It has a separate cache and
uses the SWC React plugin. Normal `npm start`, `npm run build`, and `npm run preview`
explicitly use the project's Vite 7 runtime; the explicit paths prevent the aliased
phone runtime's CLI from taking over those commands.

## Storage CORS

Card audio (`polingu-audio`) and books (`polish-declension.firebasestorage.app`) are
fetched straight from Cloud Storage, so both buckets need the origins in `cors.json`:
the hosted app, the local dev server on port 5173 and the phone-preview tunnel. A dev
server on any other port can't load audio or open books. After changing the file, apply
it to both buckets:

```bash
gsutil cors set cors.json gs://polingu-audio gs://polish-declension.firebasestorage.app
```

## Data & Audio Scripts

Content and audio pipelines are managed through `tsx` scripts (require Firebase Admin credentials):

```bash
# Declension content
npm run declension:import      # Import declension JSON into Firestore
npm run declension:update      # Correct existing cards (dry run unless --apply)
npm run declension:sync        # Sync Firestore declensions to local index
npm run declension:export      # Export declension cards to JSON

# Verb content
npm run verbs:import           # Import verbs JSON into Firestore
npm run verbs:validate         # Validate verb JSON schema
npm run verbs:sync             # Sync verbs from Firestore
npm run verbs:export           # Export verbs to JSON

# Text-to-speech audio generation
npm run audio:vocabulary
npm run audio:declension
npm run audio:sentences
npm run audio:conjugation
npm run audio:aspect-pairs
```

## Tech Stack

- **React 19** + TypeScript
- **Vite 7** — Build tool and dev server
- **MUI 7** (Material UI) + Emotion — Component library and styling
- **Firebase** — Auth, Firestore, Storage, and Cloud Functions
- **Dexie** — IndexedDB wrapper for offline-first storage
- **ts-fsrs** — Spaced repetition scheduling
- **pdfjs-dist** — In-app PDF reader
- **vite-plugin-pwa** (Workbox) — Service worker and installable PWA
- **@tanstack/react-virtual**, **@dnd-kit** — Virtualization and drag-and-drop
- **Google Cloud Text-to-Speech** — Audio generation
