/**
 * Puts both aspects of each verb on one vocabulary card ("robić / zrobić"), following a
 * reviewed plan file (see scripts/logs/aspect-pairs/plan.txt for the format).
 *
 *   npm run vocab:aspect-pairs -- --plan <plan.txt> --email <learner email>          report only
 *   npm run vocab:aspect-pairs -- --plan <plan.txt> --email <learner email> --apply  apply it
 *
 * For a group of cards that are the two aspects of one verb, one card stays: a built-in
 * card if there is one, else the card with the weaker history. In each review direction the
 * staying card takes the weaker of the group's histories (lowest FSRS stability). The other
 * cards are deleted with their review docs and audio; their example sentences stay in the
 * sentence deck as ordinary sentences, no longer linked to a word. Every card whose text
 * gains an aspect has its stability shortened, so it comes back sooner.
 *
 * Every verb card in the plan, paired or not, also gets its ja / ty forms (from forms.txt next
 * to the plan, or --forms) as the first line of its notes, which the card shows as its hint.
 *
 * Only the given learner's review history is moved. Deploy the functions first: the
 * vocabulary delete triggers must leave unlinked example sentences alone. The report (and
 * a backup, when applying) are written next to the plan.
 */
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { db } from './firebase-admin.js';
import {
  DIRECTIONS,
  buildPairChange,
  findConflicts,
  hintChange,
  label,
  parseForms,
  parsePlan,
  swapSessionIds,
  type Card,
  type Direction,
  type OtherLine,
  type PairChange,
  type PlanLine,
  type ReviewDoc,
  type SessionUpdate,
} from './lib/aspectPairPlan.js';
import { renderReport } from './lib/aspectPairReport.js';

const AUDIO_BUCKET = 'polingu-audio';
const DEFAULT_BUCKET = 'polish-declension.firebasestorage.app';
const VOCAB_EXAMPLE_TAG = 'vocab-example';
const TRIGGER_WAIT_MS = 45_000;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function readOptions() {
  const email = arg('email');
  const stabilityFactor = Number(arg('stability-factor') ?? '0.75');
  if (!email || !(stabilityFactor > 0 && stabilityFactor <= 1)) {
    console.error(
      'Usage: --plan <plan.txt> --email <learner email> [--forms <forms.txt>] [--apply] ' +
        '[--stability-factor 0.75 (0-1)]'
    );
    process.exit(1);
  }
  const planPath = resolve(arg('plan') ?? 'scripts/logs/aspect-pairs/plan.txt');
  return {
    planPath,
    formsPath: resolve(arg('forms') ?? resolve(dirname(planPath), 'forms.txt')),
    email,
    apply: process.argv.includes('--apply'),
    stabilityFactor,
  };
}

// ---------- loading ----------

async function loadCards(user: DocumentReference): Promise<Card[]> {
  const [systemSnap, customSnap] = await Promise.all([
    db.collection('vocabulary').get(),
    user.collection('customVocabulary').get(),
  ]);
  const toCard = (source: Card['source']) => (d: FirebaseFirestore.QueryDocumentSnapshot) => ({
    source,
    docId: d.id,
    ref: d.ref,
    data: d.data(),
    wordId: d.data().id ?? d.id,
  });
  return [...systemSnap.docs.map(toCard('system')), ...customSnap.docs.map(toCard('custom'))];
}

/** Finds a plan reference: s:<built-in id>, c#<custom id> or c:<custom Polish>. */
function cardResolver(cards: Card[]) {
  const find = (ref: string, matches: Card[]) => {
    if (matches.length !== 1) throw new Error(`${ref} matches ${matches.length} cards`);
    return matches[0];
  };
  const matchers: Record<string, (c: Card, value: string) => boolean> = {
    's:': (c, value) => c.source === 'system' && c.docId === value,
    'c#': (c, value) => c.source === 'custom' && c.docId === value,
    'c:': (c, value) => c.source === 'custom' && c.data.polish === value,
  };
  return (ref: string): Card => {
    const matches = matchers[ref.slice(0, 2)];
    if (!matches) throw new Error(`Bad card reference ${ref}`);
    return find(
      ref,
      cards.filter((c) => matches(c, ref.slice(2)))
    );
  };
}

/** Each plan line with its cards, refusing a card named twice. */
function groupCards(plan: PlanLine[], cards: Card[]) {
  const resolveRef = cardResolver(cards);
  const used = new Set<Card>();
  return plan.map((line) => {
    const lineCards = line.refs.map(resolveRef);
    for (const c of lineCards) {
      if (used.has(c)) throw new Error(`${label(c)} is in two plan lines`);
      used.add(c);
    }
    return { line, cards: lineCards };
  });
}

async function loadReviews(user: DocumentReference, cards: Card[]) {
  const reviews = new Map<string, ReviewDoc>();
  const key = (dir: Direction, c: Card) => `${dir}:${c.wordId}`;
  await Promise.all(
    DIRECTIONS.flatMap((dir) =>
      cards.map(async (c) => {
        const ref = user.collection(`vocabularyReviewCards-${dir}`).doc(String(c.wordId));
        const snap = await ref.get();
        if (snap.exists) reviews.set(key(dir, c), { ref, data: snap.data()! });
      })
    )
  );
  return { all: [...reviews.values()], of: (dir: Direction, c: Card) => reviews.get(key(dir, c)) };
}

/** The example sentences of cards about to be removed, still linked to them. */
async function linkedSentences(user: DocumentReference, card: Card) {
  const sentences =
    card.source === 'system' ? db.collection('sentences') : user.collection('customSentences');
  const snap = await sentences.where('sourceVocabularyId', '==', String(card.docId)).get();
  return snap.docs.map((d) => ({ ref: d.ref, polish: d.data().polish, tags: d.data().tags ?? [] }));
}

const sessionRef = (user: DocumentReference, dir: Direction) =>
  user.collection('data').doc(`vocabularyReviewSession-${dir}`);

// ---------- applying ----------

interface ApplyContext {
  uid: string;
  user: DocumentReference;
  reviewOf: (dir: Direction, c: Card) => ReviewDoc | undefined;
}

function audioFile(card: Card, uid: string) {
  if (!card.data.audioUrl) return null;
  return card.source === 'system'
    ? getStorage().bucket(AUDIO_BUCKET).file(`vocabulary/${card.docId}.mp3`)
    : getStorage()
        .bucket(DEFAULT_BUCKET)
        .file(`audio/users/${uid}/cards/vocabulary/${card.docId}.mp3`);
}

async function applyPair(change: PairChange, { uid, user, reviewOf }: ApplyContext) {
  // 1. Unlink the removed cards' examples first, so deleting the card leaves them in place.
  for (const s of change.sentences) {
    await s.ref.update({
      source: FieldValue.delete(),
      sourceVocabularyId: FieldValue.delete(),
      sourceExampleId: FieldValue.delete(),
      tags: s.tags.filter((t) => t !== VOCAB_EXAMPLE_TAG),
    });
  }
  // 2. The kept review history onto the staying card.
  for (const w of change.reviewWrites) {
    const ref = user.collection(`vocabularyReviewCards-${w.dir}`);
    await ref.doc(String(change.survivor.wordId)).set(w.after);
  }
  // 3. The staying card's text; the vocabulary triggers regenerate its audio.
  await change.survivor.ref.update({
    polish: change.after.polish,
    english: change.after.english,
    notes: change.after.notes ?? FieldValue.delete(),
    partOfSpeech: 'verb',
    aspectPairChecked: true,
  });
  // 4. The removed cards, with their review docs and audio.
  for (const removed of change.removed) {
    for (const dir of DIRECTIONS) await reviewOf(dir, removed)?.ref.delete();
    await removed.ref.delete();
    await audioFile(removed, uid)?.delete({ ignoreNotFound: true });
  }
}

/** Applies one merge with examples, then checks the delete triggers left its sentences. */
async function applyCanary(change: PairChange, context: ApplyContext, backupPath: string) {
  await applyPair(change, context);
  console.log(`Applied ${change.line.polish}; waiting for the delete triggers...`);
  await new Promise((r) => setTimeout(r, TRIGGER_WAIT_MS));
  const gone = [];
  for (const s of change.sentences) if (!(await s.ref.get()).exists) gone.push(s.ref.path);
  if (gone.length) {
    console.error(
      `A trigger deleted unlinked sentences: ${gone.join(', ')}. Deploy the functions, then ` +
        `restore them from ${backupPath}.`
    );
    process.exit(1);
  }
}

// ---------- main ----------

type Options = ReturnType<typeof readOptions>;
type OtherGroup = { line: OtherLine; cards: Card[] };

/** Everything the plan would change, read from Firestore without writing. */
async function preparePlan(options: Options, now: number) {
  const uid = (await getAuth().getUserByEmail(options.email)).uid;
  const user = db.collection('users').doc(uid);
  const cards = await loadCards(user);
  const groups = groupCards(parsePlan(readFileSync(options.planPath, 'utf8')), cards);
  const forms = parseForms(readFileSync(options.formsPath, 'utf8'));
  const pairGroups = groups.filter((g) => g.line.kind === 'P');
  const reviews = await loadReviews(
    user,
    pairGroups.flatMap((g) => g.cards)
  );

  const changes: PairChange[] = [];
  for (const g of pairGroups) {
    const change = buildPairChange(g.line as PairChange['line'], g.cards, {
      reviewOf: reviews.of,
      stabilityFactor: options.stabilityFactor,
      now,
      forms,
    });
    for (const removed of change.removed) {
      change.sentences.push(...(await linkedSentences(user, removed)));
    }
    changes.push(change);
  }

  const sessions = await Promise.all(
    DIRECTIONS.map(async (dir) => ({ dir, data: (await sessionRef(user, dir).get()).data() }))
  );
  const sessionUpdates = sessions
    .map(({ dir, data }) => (data ? swapSessionIds(dir, data, changes, now) : null))
    .filter((u): u is SessionUpdate => u !== null);

  const inPlan = new Set(groups.flatMap((g) => g.cards));
  const others = (kind: 'N' | 'X') => groups.filter((g) => g.line.kind === kind) as OtherGroup[];
  const noPair = others('N');
  return {
    uid,
    user,
    reviews,
    changes,
    inPlan,
    sessions,
    sessionUpdates,
    noPair,
    noPairHints: noPair.flatMap((g) => g.cards).map((c) => hintChange(c, forms)),
    skipped: others('X'),
    conflicts: findConflicts(
      changes,
      cards.filter((c) => !inPlan.has(c))
    ),
  };
}

type Prepared = Awaited<ReturnType<typeof preparePlan>>;

async function writeBackup(prepared: Prepared, path: string, now: number) {
  const sentences = await Promise.all(
    prepared.changes
      .flatMap((c) => c.sentences)
      .map(async (s) => ({ path: s.ref.path, data: (await s.ref.get()).data() }))
  );
  const backup = {
    takenAt: new Date(now).toISOString(),
    uid: prepared.uid,
    cards: [...prepared.inPlan].map((c) => ({ path: c.ref.path, data: c.data })),
    reviews: prepared.reviews.all.map((r) => ({ path: r.ref.path, data: r.data })),
    sentences,
    sessions: prepared.sessions.map(({ dir, data }) => ({
      path: sessionRef(prepared.user, dir).path,
      data: data ?? null,
    })),
  };
  writeFileSync(path, JSON.stringify(backup, null, 1));
  console.log(`Backup: ${path}`);
}

async function applyPlan(prepared: Prepared, backupPath: string) {
  const context: ApplyContext = {
    uid: prepared.uid,
    user: prepared.user,
    reviewOf: prepared.reviews.of,
  };
  const canary = prepared.changes.find((c) => c.sentences.length > 0);
  if (canary) await applyCanary(canary, context, backupPath);
  for (const change of prepared.changes) {
    if (change === canary) continue;
    await applyPair(change, context);
    console.log(`✓ ${change.line.polish}`);
  }
  for (const { card, after } of prepared.noPairHints) {
    await card.ref.update({
      partOfSpeech: 'verb',
      aspectPairChecked: true,
      notes: after ?? FieldValue.delete(),
    });
  }
  for (const update of prepared.sessionUpdates) {
    await sessionRef(prepared.user, update.dir).set(update.data);
  }
  console.log('Done.');
}

async function main() {
  const options = readOptions();
  const now = Date.now();
  const prepared = await preparePlan(options, now);
  const folder = dirname(options.planPath);

  const reportPath = resolve(folder, options.apply ? `applied-${now}.md` : 'report.md');
  writeFileSync(reportPath, renderReport({ ...prepared, ...options, applied: options.apply, now }));
  console.log(`Report: ${reportPath}`);
  if (prepared.conflicts.length) {
    console.log(`${prepared.conflicts.length} conflict(s); see the report.`);
    if (options.apply) process.exit(1);
  }
  if (!options.apply) return;

  const backupPath = resolve(folder, `backup-${now}.json`);
  await writeBackup(prepared, backupPath, now);
  await applyPlan(prepared, backupPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
