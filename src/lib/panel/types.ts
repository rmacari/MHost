export interface ServiceStatus {
  id: string;
  label: string;
  description: string;
  unit: string;
  active: boolean;
}

export interface ClientAccount {
  username: string;
  email: string;
  packageName: string;
  suspended: boolean;
  diskUsedMb: number;
  diskQuotaMb?: string;
  diskWebMb?: number;
  diskMailMb?: number;
  diskDbMb?: number;
  webDomains: number;
  mailDomains: number;
  databases: number;
  role?: "admin" | "reseller" | "client";
  resellerOwner?: string | null;
}

export interface HostingPackage {
  name: string;
  webDomains: string;
  mailDomains: string;
  mailAccounts?: string;
  mailQuotaMb?: string;
  planType?: "client" | "reseller";
  maxClients?: string;
  databases: string;
  diskQuotaMb: string;
  bandwidthMb: string;
  owner?: string;
  isDefault?: boolean;
}

export interface DomainItem {
  domain: string;
  owner: string;
  phpVersion: string;
  docroot: string;
  ssl: boolean;
  sslAutoRenew?: boolean;
  suspended: boolean;
  mailCount: number;
  dbCount: number;
}

export interface FirewallRule {
  id: string;
  action: string;
  protocol: string;
  port: string;
  ip: string;
  comment: string;
  suspended: boolean;
}

export interface Fail2banEntry {
  ip: string;
  chain: string;
  date: string;
  time: string;
  serviceLabel?: string;
  originJail?: string;
  banCount?: number;
  reason?: string;
}

export interface AntiSpamConfig {
  addHeader: number;
  greylist: number;
  reject: number;
  autolearn: boolean;
  clamavEnabled: boolean;
  clamavAutoUpdate: boolean;
  clamavLastUpdate: string;
  multimapActive: boolean;
}

export interface HostingOverview {
  online: boolean;
  hostingUser: string;
  system: {
    hostname: string;
    osName: string;
    kernel: string;
    uptime: string;
    cpuCores: number;
    loadAvg: string;
    ramTotalGb: number;
    ramUsedGb: number;
    ramPct: number;
    swapUsedMb: number;
    diskTotalGb: number;
    diskUsedGb: number;
    diskPct: number;
    phpVersions: string[];
    defaultPhp: string;
  };
  services: ServiceStatus[];
  clients: ClientAccount[];
  packages: HostingPackage[];
  sites: DomainItem[];
  databases: Array<{
    name: string;
    dbUser: string;
    owner: string;
    engine: string;
  }>;
  mails: Array<{
    address: string;
    domain: string;
    owner: string;
    quota?: string;
    diskUsedMb?: number;
    forwards?: string[];
    aliases?: string[];
    fwdOnly?: boolean;
  }>;
  firewallRules: FirewallRule[];
  firewallPreset: string;
  fail2banBans: Fail2banEntry[];
  clientIp: string;
  whitelistIps: string[];
  antispamConfig: AntiSpamConfig;
  antispamRules: Array<{
    type: "block" | "allow";
    target: string;
    createdAt: string;
  }>;
  antispamCustomFiles?: Array<{
    name: string;
    sizeKb: number;
    rulesCount: number;
  }>;
}
