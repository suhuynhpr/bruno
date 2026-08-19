import { findItemInCollection, findItemInCollectionByPathname } from 'utils/collections/index';

/**
 * Resolves the collection request a flow step points at.
 *
 * `itemUid` is regenerated every time a collection loads, so it only identifies a request within the
 * session that recorded it — a flow file read back from disk (or written by a teammate) carries a uid
 * that matches nothing. `itemPathname` is the reference that survives to disk, so it backs the uid
 * up. The uid still wins in-session: it follows the request through a rename or move, which leaves
 * the recorded pathname stale.
 */
export const findStepItem = (collection, step) =>
  findItemInCollection(collection, step.itemUid)
  || (step.itemPathname ? findItemInCollectionByPathname(collection, step.itemPathname) : null);
