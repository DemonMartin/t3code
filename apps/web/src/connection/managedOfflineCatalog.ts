import type { ConnectionCatalogEntry } from "@t3tools/client-runtime/connection";
import type { EnvironmentCatalogState } from "@t3tools/client-runtime/state/connections";
import { withManagedOfflineEntries } from "@t3tools/client-runtime/state/plugins";
import type { EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

/**
 * The plugin-managed environments this device has no saved connection for, written from the
 * plugins' reports (see `startManagedEnvironmentShells`). Written, not derived: the reports are
 * read through the catalog this extends.
 */
export const managedOfflineEntriesAtom = Atom.make<
  ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>
>(new Map()).pipe(Atom.keepAlive, Atom.withLabel("managed-offline-catalog-entries"));

/**
 * The catalog views read lists every managed environment, so each device shows every sandbox's
 * threads without having paired it. `registeredCatalogValueAtom` keeps the saved connections
 * alone, for what pairs, removes or waits for a connection.
 */
export function withManagedOfflineCatalog<
  T extends { readonly catalogValueAtom: Atom.Atom<EnvironmentCatalogState> },
>(atoms: T) {
  const catalogValueAtom = Atom.make((get): EnvironmentCatalogState => {
    const saved = get(atoms.catalogValueAtom);
    const entries = withManagedOfflineEntries(saved.entries, get(managedOfflineEntriesAtom));
    return entries === saved.entries ? saved : { ...saved, entries };
  }).pipe(Atom.withLabel("environment-catalog-value-with-managed"));
  return { ...atoms, catalogValueAtom, registeredCatalogValueAtom: atoms.catalogValueAtom };
}
