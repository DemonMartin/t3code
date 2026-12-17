import { createEnvironmentCatalogAtoms } from "@t3tools/client-runtime/state/connections";

import { withManagedOfflineCatalog } from "./managedOfflineCatalog";
import { connectionAtomRuntime } from "./runtime";

export const environmentCatalog = withManagedOfflineCatalog(
  createEnvironmentCatalogAtoms(connectionAtomRuntime),
);
