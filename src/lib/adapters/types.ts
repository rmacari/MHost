export interface SiteItem {
  domain: string;
  phpVersion: string;
  docroot: string;
  sslEnabled: boolean;
  owner: string;
  status: string;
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

export interface PanelInventory {
  panelType: "plesk" | "hestia" | "linux";
  panelVersion: string;
  installed: boolean;
  sites: SiteItem[];
  databases: DatabaseItem[];
  mails: MailItem[];
  wordpressCount: number;
  notes: string[];
}
