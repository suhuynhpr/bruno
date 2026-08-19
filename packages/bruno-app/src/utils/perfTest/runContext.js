import { targetHostsOf } from '@usebruno/perf';
import { findEnvironmentInCollection } from 'utils/collections/index';

/**
 * What a run was pointed at, recorded alongside how hard it pushed.
 *
 * History previously kept only the load shape, so two runs against different environments were
 * indistinguishable in the table and the percentage between them read as a regression in one system
 * rather than a difference between two. This is what `isComparableTo` uses to refuse that comparison.
 *
 * Read when the run starts, not when it finishes: the environment can be switched while a run is still
 * going, and the record has to describe the run that happened.
 *
 * The setup phase's hosts are left out. Setup is excluded from every other number in the record because
 * it is not part of what the run measures, and including its host here would make two runs incomparable
 * over a login endpoint neither of them was testing.
 */
export const readRunContext = async ({ collection, steps }) => {
  const environment = collection?.activeEnvironmentUid
    ? findEnvironmentInCollection(collection, collection.activeEnvironmentUid)
    : null;

  const { ipcRenderer } = window;
  // Provenance is worth having and never worth failing a run over — a collection outside a repository
  // simply records none.
  const git = await ipcRenderer.invoke('renderer:read-git-context', collection?.pathname).catch(() => null);

  return {
    environmentName: environment?.name || null,
    targets: targetHostsOf(steps),
    git: git || null
  };
};
