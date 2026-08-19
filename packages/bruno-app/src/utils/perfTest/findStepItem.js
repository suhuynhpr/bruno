import { findItemInCollection, findItemInCollectionByPathname } from 'utils/collections/index';
import { getAbsoluteFilePath } from 'utils/common/path';

/**
 * Resolves the collection request a flow step points at.
 *
 * `itemUid` is regenerated every time a collection loads, so it only identifies a request within the
 * session that recorded it — a flow file read back from disk (or written by a teammate) carries a uid
 * that matches nothing. `itemPathname` is the reference that survives to disk, so it backs the uid
 * up. The uid still wins in-session: it follows the request through a rename or move, which leaves
 * the recorded pathname stale.
 *
 * `itemPathname` is recorded relative to the collection root (see AddStepNode/FlowEditor/
 * SetupEditor), so a flow file — and the collection it belongs to — can move to a different machine
 * or directory and still resolve its steps. Older flow files recorded an absolute pathname; that is
 * tried first so they keep resolving unmoved, then this falls back to treating the value as
 * collection-relative. Mirror any change here in bruno-cli's `findStepItem`
 * (packages/bruno-cli/src/utils/perf.js) so `bru run` and the app resolve a flow the same way.
 */
export const findStepItem = (collection, step) => {
  const byUid = findItemInCollection(collection, step.itemUid);
  if (byUid) return byUid;
  if (!step.itemPathname) return null;

  const byAbsolutePathname = findItemInCollectionByPathname(collection, step.itemPathname);
  if (byAbsolutePathname) return byAbsolutePathname;

  if (!collection?.pathname) return null;
  const resolved = getAbsoluteFilePath(collection.pathname, step.itemPathname);
  return resolved !== step.itemPathname ? findItemInCollectionByPathname(collection, resolved) : null;
};
