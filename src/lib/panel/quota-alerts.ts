import type { ClientAccount, DomainItem, HostingOverview, HostingPackage } from "./types";

export interface QuotaMetricAlert {
  key: "disk" | "domains" | "mails" | "dbs";
  label: string;
  usedLabel: string;
  limitLabel: string;
  pct: number;
  extra: string;
}

export interface AccountQuotaAlert {
  client: ClientAccount;
  domains: DomainItem[];
  metrics: QuotaMetricAlert[];
  maxPct: number;
  isCritical: boolean;
}

function parseLimit(raw?: string): number {
  if (!raw) return 0;
  const s = raw.trim().toLowerCase();
  if (!s || s === "unlimited" || s === "0") return 0;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function fmtMb(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1).replace(".", ",")} GB`;
  return `${Math.round(mb)} MB`;
}

export function computeQuotaAlerts(data: HostingOverview, thresholdPct = 80): AccountQuotaAlert[] {
  const pkgMap = new Map<string, HostingPackage>(data.packages.map((p) => [p.name, p]));
  const sitesByOwner = new Map<string, DomainItem[]>();
  for (const s of data.sites) {
    const arr = sitesByOwner.get(s.owner) || [];
    arr.push(s);
    sitesByOwner.set(s.owner, arr);
  }
  const mailCountByOwner = new Map<string, number>();
  for (const m of data.mails) {
    mailCountByOwner.set(m.owner, (mailCountByOwner.get(m.owner) || 0) + 1);
  }

  const results: AccountQuotaAlert[] = [];

  for (const c of data.clients) {
    if (c.username === "admin" || c.username === "mhostadmin" || c.username === "root") continue;
    const pkg = pkgMap.get(c.packageName);
    const hits: QuotaMetricAlert[] = [];

    const diskLim = parseLimit(pkg?.diskQuotaMb || c.diskQuotaMb);
    if (diskLim > 0) {
      const pct = Math.round((c.diskUsedMb / diskLim) * 100);
      if (pct >= thresholdPct) {
        const diff = c.diskUsedMb - diskLim;
        hits.push({
          key: "disk",
          label: "Disco Total",
          usedLabel: fmtMb(c.diskUsedMb),
          limitLabel: fmtMb(diskLim),
          pct,
          extra: diff > 0 ? `+${fmtMb(diff)} excedido` : `${fmtMb(Math.max(0, -diff))} livres`,
        });
      }
    }

    const domLim = parseLimit(pkg?.webDomains);
    if (domLim > 0) {
      const pct = Math.round((c.webDomains / domLim) * 100);
      if (pct >= thresholdPct) {
        const diff = c.webDomains - domLim;
        hits.push({
          key: "domains",
          label: "Domínios Web",
          usedLabel: String(c.webDomains),
          limitLabel: String(domLim),
          pct,
          extra: diff > 0 ? `+${diff} acima` : diff === 0 ? "no limite" : `resta(m) ${-diff}`,
        });
      }
    }

    const mailLim = parseLimit(pkg?.mailAccounts);
    const mailUsed = mailCountByOwner.get(c.username) || 0;
    if (mailLim > 0) {
      const pct = Math.round((mailUsed / mailLim) * 100);
      if (pct >= thresholdPct) {
        const diff = mailUsed - mailLim;
        hits.push({
          key: "mails",
          label: "Contas de E-mail",
          usedLabel: String(mailUsed),
          limitLabel: String(mailLim),
          pct,
          extra: diff > 0 ? `+${diff} acima` : diff === 0 ? "no limite" : `resta(m) ${-diff}`,
        });
      }
    }

    const dbLim = parseLimit(pkg?.databases);
    if (dbLim > 0) {
      const pct = Math.round((c.databases / dbLim) * 100);
      if (pct >= thresholdPct) {
        const diff = c.databases - dbLim;
        hits.push({
          key: "dbs",
          label: "Bancos MariaDB",
          usedLabel: String(c.databases),
          limitLabel: String(dbLim),
          pct,
          extra: diff > 0 ? `+${diff} acima` : diff === 0 ? "no limite" : `resta(m) ${-diff}`,
        });
      }
    }

    if (hits.length > 0) {
      const maxPct = Math.max(...hits.map((h) => h.pct));
      results.push({
        client: c,
        domains: sitesByOwner.get(c.username) || [],
        metrics: hits.sort((a, b) => b.pct - a.pct),
        maxPct,
        isCritical: maxPct >= 100,
      });
    }
  }

  return results.sort((a, b) => b.maxPct - a.maxPct);
}
