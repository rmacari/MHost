import type { PanelInventory } from "@/lib/adapters/types";
import type { ServerRecord } from "@/lib/db/schema";
import type { ServerMetrics } from "@/lib/ssh";

export interface InspectResponse {
  server: ServerRecord;
  metrics: ServerMetrics;
  inventory: PanelInventory | null;
  hestiaInstallCommand: string;
}

export type ConsoleTab =
  | "overview"
  | "sites"
  | "data"
  | "migrator"
  | "provision";
