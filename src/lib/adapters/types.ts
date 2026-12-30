export interface SiteItem {
  domain: string;
  phpVersion: string;
  docroot: string;
  sslEnabled: boolean;
  owner: string;
  sysUser?: string;
  accountUser?: string;
  resellerOwner?: string | null;
  planName?: string;
  status: string;
}

export interface MigratedPlanItem {
  name: string;
  safeName: string;
  ownerReseller: string | null;
  diskQuotaMb: string;
  bandwidthMb: string;
  webDomains: string;
  mailDomains: string;
  databases: string;
}

export interface MigratedAccountItem {
  username: string;
  email: string;
  role: "reseller" | "client";
  resellerOwner: string | null;
  planName: string;
  suspended: boolean;
}

export interface DatabaseItem {
  name: string;
  domain: string;
  engine: string;
  owner: string;
}

export interface MailItem {
  address: string;
  domain: string;
  type: "mailbox" | "alias";
}

export type SourceKind =
  | "plesk"
  | "cpanel"
  | "directadmin"
  | "cyberpanel"
  | "linux_panel"
  | "linux_raw";

export interface PanelInventory {
  panelType: "plesk" | "hestia" | "linux";
  sourceType?: SourceKind;
  sourceLabel?: string;
  osName?: string;
  panelVersion: string;
  installed: boolean;
  sites: SiteItem[];
  databases: DatabaseItem[];
  mails: MailItem[];
  plans?: MigratedPlanItem[];
  accounts?: MigratedAccountItem[];
  rspamdRulesCount?: number;
  spamAssassinFiles?: string[];
  wordpressCount: number;
  notes: string[];
}
