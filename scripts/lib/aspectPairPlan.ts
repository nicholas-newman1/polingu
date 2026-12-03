/**
 * The pure part of scripts/vocab-aspect-pairs.ts: reading the plan file and working out
 * what each card group becomes. Nothing here touches Firestore.
 */
import type { DocumentData, DocumentReference } from 'firebase-admin/firestore';
import { setInSessionList } from '../../src/lib/reviewSession/sessionLists.js';
import { conjugationHint, withHint, type VerbForms } from '../../src/lib/utils/aspectPairs.js';

export const DIRECTIONS = ['pl-en', 'en-pl'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- plan file ----------

export interface PairLine {
  kind: 'P';
  refs: string[];
  polish: string;
  english: string;
  notes: string;
  comment: string;
}
export interface OtherLine {
  kind: 'N' | 'X';
  refs: string[];
  reason: string;
}
export type PlanLine = PairLine | OtherLine;

const PAIR_FORMAT = /^\S[^/]*\S \/ \S[^/]*\S$/;

function parseLine(raw: string, lineNumber: number): PlanLine {
  const parts = raw.split('|').map((p) => p.trim());
  const [kind, refList = '', ...rest] = parts;
  const refs = refList
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
  if (refs.length === 0) throw new Error(`Plan line ${lineNumber} names no cards`);
  if (kind === 'N' || kind === 'X') return { kind, refs, reason: rest[0] ?? '' };
  if (kind !== 'P') throw new Error(`Plan line ${lineNumber}: unknown kind "${kind}"`);

  const [polish = '', english = '=', notes = '=', comment = ''] = rest;
  if (!PAIR_FORMAT.test(polish)) {
    throw new Error(`Plan line ${lineNumber}: "${polish}" is not "imperfective / perfective"`);
  }
  return { kind, refs, polish, english, notes, comment };
}

/** A file's lines with their numbers, skipping blanks and `#` comments. */
function contentLines(text: string) {
  return text
    .split('\n')
    .map((raw, index) => ({ raw, lineNumber: index + 1 }))
    .filter(({ raw }) => raw.trim() && !raw.trimStart().startsWith('#'));
}

/** Plan lines, skipping blanks and `#` comments. */
export function parsePlan(text: string): PlanLine[] {
  return contentLines(text).map(({ raw, lineNumber }) => parseLine(raw, lineNumber));
}

/** forms.txt: `<infinitive> | <ja>, <ty>`, or `<card Polish> | <hint>` for one card. */
export function parseForms(text: string): VerbForms {
  const forms: VerbForms = {};
  for (const { raw, lineNumber } of contentLines(text)) {
    const [key = '', value = ''] = raw.split('|').map((p) => p.trim());
    if (!key || !value) throw new Error(`Forms line ${lineNumber} needs "<verb> | <forms>"`);
    if (forms[key]) throw new Error(`Forms line ${lineNumber}: "${key}" is listed twice`);
    forms[key] = value;
  }
  return forms;
}

// ---------- cards ----------

export interface Card {
  source: 'system' | 'custom';
  docId: string;
  ref: DocumentReference;
  data: DocumentData;
  /** The id review docs and session lists use: the word's own `id` field. */
  wordId: string | number;
}

export interface ReviewDoc {
  ref: DocumentReference;
  data: DocumentData;
}

/** A card's review doc in one direction, if it has been studied that way. */
type ReviewLookup = (dir: Direction, card: Card) => ReviewDoc | undefined;

export const label = (c: Card) =>
  `${c.source === 'system' ? 'built-in' : 'custom'} "${c.data.polish}"`;

const stabilityOf = (r: ReviewDoc | undefined): number =>
  typeof r?.data.fsrsCard?.stability === 'number' ? r.data.fsrsCard.stability : Infinity;

const dueOf = (r: ReviewDoc | undefined) => String(r?.data.fsrsCard?.due ?? '');

function stripAspectMarkers(english: string): string {
  return english
    .replace(/\s*\((?:perf|imperf|impf|imprf|pf)\.?\)/gi, '')
    .replace(/\s+;/g, ';')
    .trim();
}

/** A card's notes, minus a note that only named its aspect. */
function keepNotes(notes: unknown): string | undefined {
  const text = typeof notes === 'string' ? notes.trim() : '';
  if (!text || /^(im)?perfective\.?$/i.test(text)) return undefined;
  return text;
}

function notesFor(line: PairLine, survivor: Card): string | undefined {
  if (line.notes === '-') return undefined;
  if (line.notes === '=') return keepNotes(survivor.data.notes);
  return line.notes;
}

/** The review doc with stability and interval cut by `factor`, if it is in the Review state. */
function shorten(data: DocumentData, factor: number, now: number): DocumentData {
  const card = data.fsrsCard;
  if (!card || card.state !== 2 || factor === 1) return data;
  const lastReview = Date.parse(card.last_review);
  const oldDue = Date.parse(card.due);
  if (!Number.isFinite(lastReview) || !(oldDue > now)) return data;
  const interval = card.scheduled_days ?? (oldDue - lastReview) / DAY_MS;
  const scheduledDays = Math.max(1, Math.round(interval * factor));
  const due = Math.max(lastReview + scheduledDays * DAY_MS, now);
  return {
    ...data,
    fsrsCard: {
      ...card,
      stability: card.stability * factor,
      scheduled_days: scheduledDays,
      due: new Date(due).toISOString(),
    },
  };
}

// ---------- what a group becomes ----------

export interface ReviewWrite {
  dir: Direction;
  /** The card whose history is kept. */
  from: Card;
  /** That history as it is now. */
  before: DocumentData;
  /** What the staying card gets. */
  after: DocumentData;
}

export interface DetachedSentence {
  ref: DocumentReference;
  polish: string;
  tags: string[];
}

export interface PairChange {
  line: PairLine;
  survivor: Card;
  removed: Card[];
  /** Whether the card now asks for more than before (a new aspect or a merge). */
  contentChanged: boolean;
  before: { polish: string; english: string; notes?: string };
  after: { polish: string; english: string; notes?: string };
  /** The ja / ty forms put at the top of the notes, or null when forms.txt lacks a verb. */
  hint: string | null;
  reviewWrites: ReviewWrite[];
  sentences: DetachedSentence[];
}

/** A built-in card if the group has one, then the one with the weakest history. */
function chooseSurvivor(cards: Card[], reviewOf: ReviewLookup): Card {
  const minStability = (c: Card) =>
    Math.min(...DIRECTIONS.map((dir) => stabilityOf(reviewOf(dir, c))));
  const builtIn = cards.filter((c) => c.source === 'system');
  const preferred = builtIn.length ? builtIn : cards;
  return [...preferred].sort((a, b) => minStability(a) - minStability(b))[0];
}

/** The group's weakest history in one direction: lowest stability, then earliest due. */
function weakestIn(dir: Direction, cards: Card[], reviewOf: ReviewLookup): Card | undefined {
  return cards
    .filter((c) => reviewOf(dir, c))
    .sort(
      (a, b) =>
        stabilityOf(reviewOf(dir, a)) - stabilityOf(reviewOf(dir, b)) ||
        dueOf(reviewOf(dir, a)).localeCompare(dueOf(reviewOf(dir, b)))
    )[0];
}

interface BuildOptions {
  reviewOf: ReviewLookup;
  stabilityFactor: number;
  now: number;
  forms: VerbForms;
}

/** What one plan line does to its cards; `sentences` is filled in by the caller. */
export function buildPairChange(
  line: PairLine,
  cards: Card[],
  { reviewOf, stabilityFactor, now, forms }: BuildOptions
): PairChange {
  const survivor = chooseSurvivor(cards, reviewOf);
  const removed = cards.filter((c) => c !== survivor);
  const oldForms = cards.flatMap((c) => String(c.data.polish).split(/\s*[/,]\s*/));
  const contentChanged =
    removed.length > 0 || line.polish.split(' / ').some((f) => !oldForms.includes(f));

  const reviewWrites: ReviewWrite[] = [];
  for (const dir of DIRECTIONS) {
    const from = weakestIn(dir, cards, reviewOf);
    if (!from) continue;
    const before = reviewOf(dir, from)!.data;
    const moved = { ...before, wordId: survivor.wordId };
    const after = contentChanged ? shorten(moved, stabilityFactor, now) : moved;
    if (from !== survivor || after !== moved) reviewWrites.push({ dir, from, before, after });
  }

  const english =
    line.english === '=' ? stripAspectMarkers(String(survivor.data.english ?? '')) : line.english;
  const hint = conjugationHint(line.polish, forms);
  return {
    line,
    survivor,
    removed,
    contentChanged,
    before: {
      polish: survivor.data.polish,
      english: survivor.data.english,
      notes: survivor.data.notes,
    },
    after: {
      polish: line.polish,
      english,
      notes: withHint(notesFor(line, survivor), hint),
    },
    hint,
    reviewWrites,
    sentences: [],
  };
}

/** A verb card with no pair keeps its text and gains its ja / ty forms as a hint. */
export interface HintChange {
  card: Card;
  hint: string | null;
  before?: string;
  after?: string;
}

export function hintChange(card: Card, forms: VerbForms): HintChange {
  const before = typeof card.data.notes === 'string' ? card.data.notes : undefined;
  const hint = conjugationHint(String(card.data.polish), forms);
  return { card, hint, before, after: withHint(before, hint) };
}

/** Pairs that would put one form on two cards, inside or outside the plan. */
export function findConflicts(changes: PairChange[], cardsOutsidePlan: Card[]): string[] {
  const conflicts: string[] = [];
  const owner = new Map<string, string>();
  for (const change of changes) {
    const name = `"${change.line.polish}"`;
    for (const form of [...change.line.polish.split(' / '), change.line.polish]) {
      const key = form.toLowerCase();
      const other = owner.get(key);
      if (other && other !== name) conflicts.push(`"${form}" would be on ${other} and ${name}`);
      owner.set(key, name);
    }
  }
  for (const card of cardsOutsidePlan) {
    const other = owner.get(
      String(card.data.polish ?? '')
        .trim()
        .toLowerCase()
    );
    if (other) conflicts.push(`${label(card)} (not in the plan) duplicates a side of ${other}`);
  }
  return conflicts;
}

export interface SessionUpdate {
  dir: Direction;
  data: DocumentData;
  swaps: string[];
}

/** Today's session lists with each removed card's id swapped for the staying card's. */
export function swapSessionIds(
  dir: Direction,
  session: DocumentData,
  changes: PairChange[],
  now: number
): SessionUpdate | null {
  let data = session;
  const swaps: string[] = [];
  const has = (list: string, id: string | number) =>
    ((data[list] ?? []) as (string | number)[]).some((x) => String(x) === String(id));
  for (const change of changes) {
    for (const removed of change.removed) {
      for (const list of ['reviewedToday', 'newCardsToday'] as const) {
        if (!has(list, removed.wordId)) continue;
        data = setInSessionList(data as never, list, removed.wordId, false, now);
        data = setInSessionList(data as never, list, change.survivor.wordId, true, now);
        swaps.push(`${list}: ${label(removed)} → ${label(change.survivor)}`);
      }
    }
  }
  return swaps.length ? { dir, data, swaps } : null;
}
