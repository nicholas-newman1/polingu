import {
  onSnapshot,
  type DocumentData,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';

/**
 * `onSnapshot` for lists this app keeps its own copy of: it hears only what the server has
 * confirmed. Firestore also answers from a cache of its own, which can lack items, and without a
 * connection that is all it has; taking that for the whole list would drop items from the copy.
 */
export function onServerSnapshot(
  query: Query,
  onNext: (snapshot: QuerySnapshot<DocumentData>) => void,
  onError: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    query,
    // Otherwise nothing is heard when the server confirms that the cached list was right.
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!snapshot.metadata.fromCache) onNext(snapshot);
    },
    onError
  );
}
