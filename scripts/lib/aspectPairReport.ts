/** The Markdown report scripts/vocab-aspect-pairs.ts writes before (or while) applying a plan. */
import type { DocumentData } from 'firebase-admin/firestore';
import {
  DAY_MS,
  label,
  type Card,
  type HintChange,
  type OtherLine,
  type PairChange,
  type SessionUpdate,
} from './aspectPairPlan.js';

export interface ReportInput {
  applied: boolean;
  now: number;
  planPath: string;
  stabilityFactor: number;
  changes: PairChange[];
  noPair: { line: OtherLine; cards: Card[] }[];
  noPairHints: HintChange[];
  skipped: { line: OtherLine; cards: Card[] }[];
  conflicts: string[];
  sessionUpdates: SessionUpdate[];
}

const esc = (s: unknown) => String(s ?? '').replace(/\|/g, '\\|');
/** Notes as one table cell: their lines joined with <br>. */
const notesCell = (notes: string | undefined) => esc(notes ?? '-').replace(/\n/g, '<br>');
const day = (iso: unknown) => (typeof iso === 'string' && iso ? iso.slice(0, 10) : '-');
const stability = (d: DocumentData) => Number(d.fsrsCard?.stability ?? NaN).toFixed(1);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function histories(change: PairChange): string {
  const lines = change.reviewWrites.map((w) => {
    const from = w.from === change.survivor ? 'own' : `from ${label(w.from)}`;
    return (
      `${w.dir}: ${from}, stability ${stability(w.before)} → ${stability(w.after)}, ` +
      `due ${day(w.before.fsrsCard?.due)} → ${day(w.after.fsrsCard?.due)}`
    );
  });
  return lines.join('<br>') || 'unchanged';
}

function dueWithin(changes: PairChange[], days: number, now: number, pick: 'before' | 'after') {
  return changes
    .flatMap((c) => c.reviewWrites)
    .filter((w) => Date.parse(w[pick].fsrsCard?.due ?? '') <= now + days * DAY_MS).length;
}

function summary(input: ReportInput): string[] {
  const { changes, now } = input;
  const merges = changes.filter((c) => c.removed.length > 0);
  const singles = changes.filter((c) => c.removed.length === 0);
  const due = (days: number) =>
    `${dueWithin(changes, days, now, 'before')} before, ${dueWithin(changes, days, now, 'after')} after`;
  return [
    `- ${merges.length} merges (${sum(merges.map((c) => c.removed.length))} cards removed)`,
    `- ${singles.filter((c) => c.contentChanged).length} cards gain their pair`,
    `- ${singles.filter((c) => !c.contentChanged).length} cards only change format`,
    `- ${sum(input.noPair.map((g) => g.cards.length))} verbs with no pair (text unchanged)`,
    `- ${sum(input.skipped.map((g) => g.cards.length))} cards skipped (not a single verb infinitive)`,
    `- ${changes.filter((c) => c.hint).length + input.noPairHints.filter((h) => h.hint).length} verb cards get their ja / ty forms as a hint; ${missingHints(input).length} get none (listed below)`,
    `- ${sum(changes.map((c) => c.sentences.length))} example sentences detached from removed cards`,
    `- Review histories due within 7 days: ${due(7)}; within 30 days: ${due(30)}`,
  ];
}

/** Verb cards forms.txt has no hint for. */
function missingHints(input: ReportInput): string[] {
  return [
    ...input.changes.filter((c) => !c.hint).map((c) => c.after.polish),
    ...input.noPairHints.filter((h) => !h.hint).map((h) => String(h.card.data.polish)),
  ];
}

function checksTable(changes: PairChange[]): string[] {
  const checks = changes.filter((c) => c.line.comment.startsWith('CHECK:'));
  return [
    `## Worth a second look (${checks.length})`,
    '',
    '| Card(s) | After | Why |',
    '|---|---|---|',
    ...checks.map((c) => {
      const cards = [c.survivor, ...c.removed].map((x) => x.data.polish).join(' + ');
      const why = c.line.comment.replace(/^CHECK:\s*/, '');
      return `| ${esc(cards)} | ${esc(c.after.polish)} | ${esc(why)} |`;
    }),
  ];
}

function mergesTable(changes: PairChange[]): string[] {
  const merges = changes.filter((c) => c.removed.length > 0);
  return [
    `## Merges (${merges.length})`,
    '',
    '| Cards | Stays | After | English after | Notes after (first line is the hint) | Review history kept |',
    '|---|---|---|---|---|---|',
    ...merges.map((c) => {
      const cards = [c.survivor, ...c.removed].map(label).join('<br>');
      return `| ${esc(cards)} | ${esc(label(c.survivor))} | ${esc(c.after.polish)} | ${esc(c.after.english)} | ${notesCell(c.after.notes)} | ${histories(c)} |`;
    }),
  ];
}

function beforeAfter(before: string | undefined, after: string | undefined): string {
  return (before ?? '') === (after ?? '')
    ? notesCell(after)
    : `${notesCell(before)} → ${notesCell(after)}`;
}

function singlesTable(changes: PairChange[]): string[] {
  const singles = changes.filter((c) => c.removed.length === 0);
  return [
    `## Cards that gain their pair or change format (${singles.length})`,
    '',
    '| Card | Before | After | English | Notes (first line is the hint) | Review history |',
    '|---|---|---|---|---|---|',
    ...singles.map((c) => {
      const source = c.survivor.source === 'system' ? 'built-in' : 'custom';
      return `| ${source} | ${esc(c.before.polish)} | ${esc(c.after.polish)} | ${beforeAfter(c.before.english, c.after.english)} | ${beforeAfter(c.before.notes, c.after.notes)} | ${histories(c)} |`;
    }),
  ];
}

export function renderReport(input: ReportInput): string {
  const { changes, conflicts, sessionUpdates } = input;
  const status = input.applied ? 'Applied' : 'Report only, nothing written';
  const withSentences = changes.filter((c) => c.sentences.length);
  return [
    '# Aspect-pair change report',
    '',
    `${status}: ${new Date(input.now).toISOString()}. Plan: \`${input.planPath}\`. Stability factor for changed cards: ${input.stabilityFactor}.`,
    '',
    ...summary(input),
    '',
    `## Conflicts (${conflicts.length})`,
    '',
    conflicts.length ? conflicts.map((c) => `- ${c}`).join('\n') : 'None.',
    '',
    ...checksTable(changes),
    '',
    ...mergesTable(changes),
    '',
    ...singlesTable(changes),
    '',
    `## Verbs with no pair (${sum(input.noPair.map((g) => g.cards.length))})`,
    '',
    ...input.noPair.map((g) => {
      const hints = g.cards.map((c) => input.noPairHints.find((h) => h.card === c)?.hint);
      const hint = hints.filter(Boolean).join('; ');
      return `- ${g.cards.map(label).join(', ')}: ${g.line.reason}${hint ? `. Hint: ${hint}` : ''}`;
    }),
    '',
    `## Verb cards without a hint (${missingHints(input).length})`,
    '',
    missingHints(input).length
      ? missingHints(input)
          .map((polish) => `- ${polish}: add its forms to forms.txt`)
          .join('\n')
      : 'None.',
    '',
    '## Skipped',
    '',
    ...input.skipped.map(
      (g) => `- ${g.line.reason}: ${g.cards.map((c) => c.data.polish).join(', ')}`
    ),
    '',
    '## Example sentences kept as ordinary sentences',
    '',
    ...withSentences.map(
      (c) =>
        `- from ${c.removed.map(label).join(', ')}: ${c.sentences.map((s) => `"${s.polish}"`).join('; ')}`
    ),
    '',
    "## Today's session lists",
    '',
    sessionUpdates.length
      ? sessionUpdates.flatMap((s) => s.swaps.map((w) => `- ${s.dir} ${w}`)).join('\n')
      : 'Nothing to change.',
    '',
  ].join('\n');
}
