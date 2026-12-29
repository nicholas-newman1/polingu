/**
 * Sets the share of cards one learner should still know when they come due, in every review
 * deck, and moves the due dates of the cards they have already studied to match.
 *
 *   npm run review:target-recall -- --email <learner email> --recall 0.85          report only
 *   npm run review:target-recall -- --email <learner email> --recall 0.85 --apply  apply it
 *
 * Due dates only ever move later (see stretchDue.ts), so raising the target again affects
 * cards from their next review on. A card reviewed while this runs is left as that review
 * scheduled it. The report's "target now" shows whether an earlier run still holds.
 *
 * Applying first backs up every deck's settings and cards to scripts/logs/target-recall/.
 * To undo it, never write those docs back whole, which would lose the reviews done since:
 * restore only fsrsCard.due and fsrsCard.scheduled_days, and only on cards whose
 * fsrsCard.last_review still equals the backup's.
 *
 * An app that is already open keeps its session's old queue. Afterwards, open the app on
 * each device, give it a few seconds to sync, and only then open a deck.
 */
import { getAuth } from 'firebase-admin/auth';
import type { DocumentReference, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { mkdirSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import type { Card as FSRSCard } from 'ts-fsrs';
import { db } from './firebase-admin.js';
import { stretchDue, type StoredFsrsCard } from './lib/stretchDue.js';
import isDue from '../src/lib/fsrsUtils/isDue.js';
import { REVIEW_DECK_DOCS } from '../src/lib/storage/reviewDeckDocs.js';

const BACKUP_FOLDER = resolve('scripts/logs/target-recall');
const WRITES_AT_ONCE = 100;
/** gRPC's code for a write whose document changed since it was read. */
const FAILED_PRECONDITION = 9;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function readOptions() {
  const email = arg('email');
  const recall = Number(arg('recall'));
  if (!email || !(recall >= 0.7 && recall <= 0.97)) {
    console.error('Usage: --email <learner email> --recall <0.7 to 0.97> [--apply]');
    process.exit(1);
  }
  return { email, recall, apply: process.argv.includes('--apply') };
}

const PARTS = Object.entries(REVIEW_DECK_DOCS).flatMap(([deck, parts]) =>
  Object.entries(parts).map(([part, docs]) => ({
    name: part === 'all' ? deck : `${deck} ${part}`,
    ...docs,
  }))
);

const storedCard = (doc: QueryDocumentSnapshot) => doc.data().fsrsCard as StoredFsrsCard;

const countDue = (cards: StoredFsrsCard[]) =>
  cards.filter((card) => isDue(card as unknown as FSRSCard)).length;

/** One deck part's settings and cards, and the due dates that would change. */
async function planPart(user: DocumentReference, part: (typeof PARTS)[number], recall: number) {
  const settings = await user.collection('data').doc(part.settings).get();
  const { docs } = await user.collection(part.cards).get();
  const changes = docs.flatMap((doc) => {
    const to = stretchDue(storedCard(doc), recall);
    return to ? [{ doc, to }] : [];
  });
  const moved = new Map(changes.map(({ doc, to }) => [doc.id, to]));
  const after = docs.map((doc) => ({ ...storedCard(doc), ...moved.get(doc.id) }));
  return {
    name: part.name,
    settings,
    docs,
    changes,
    report: {
      'target now': settings.data()?.targetRecall ?? 'default',
      studied: docs.length,
      moved: changes.length,
      'due today': countDue(docs.map(storedCard)),
      'due after': countDue(after),
    },
  };
}

type PartPlan = Awaited<ReturnType<typeof planPart>>;

function writeBackup(plans: PartPlan[]) {
  mkdirSync(BACKUP_FOLDER, { recursive: true });
  const path = resolve(BACKUP_FOLDER, `backup-${Date.now()}.json`);
  const backup = plans.flatMap(({ settings, docs }) =>
    [settings, ...docs].map((doc) => ({ path: doc.ref.path, data: doc.data() ?? null }))
  );
  writeFileSync(path, JSON.stringify(backup, null, 1));
  console.log(`Backup: ${path}`);
}

/** Moves one card's due date, unless it has been reviewed since it was read. */
async function moveCard({ doc, to }: PartPlan['changes'][number]): Promise<boolean> {
  try {
    await doc.ref.update(
      { 'fsrsCard.due': to.due, 'fsrsCard.scheduled_days': to.scheduled_days },
      { lastUpdateTime: doc.updateTime }
    );
    return true;
  } catch (e) {
    if ((e as { code?: number }).code === FAILED_PRECONDITION) return false;
    throw e;
  }
}

async function applyPart({ name, settings, changes }: PartPlan, recall: number) {
  await settings.ref.set({ targetRecall: recall }, { merge: true });
  let moved = 0;
  for (let i = 0; i < changes.length; i += WRITES_AT_ONCE) {
    const results = await Promise.all(changes.slice(i, i + WRITES_AT_ONCE).map(moveCard));
    moved += results.filter(Boolean).length;
  }
  const skipped = changes.length - moved;
  console.log(`✓ ${name}: moved ${moved}${skipped ? `, ${skipped} changed meanwhile` : ''}`);
}

async function main() {
  const { email, recall, apply } = readOptions();
  const { uid } = await getAuth().getUserByEmail(email);
  const user = db.collection('users').doc(uid);
  const plans = await Promise.all(PARTS.map((part) => planPart(user, part, recall)));
  console.table(Object.fromEntries(plans.map((p) => [p.name, p.report])));
  if (!apply) return;

  writeBackup(plans);
  for (const plan of plans) await applyPart(plan, recall);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
