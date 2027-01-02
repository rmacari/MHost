import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, ensureDatabase } from "@/lib/db";
import { externalMailAccounts } from "@/lib/db/schema";
import { authorizeMailbox, type MailAccess, withImap } from "@/lib/mail-client";

const PAGE_SIZE = 30;

interface MsgItem {
  uid: number;
  fromName: string;
  fromAddress: string;
  subject: string;
  date: string;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  size: number;
  accountExtId?: string;
  accountEmail?: string;
  accountLabel?: string;
  accountColorIndex?: number;
}

async function fetchAccountMessages(
  access: MailAccess,
  folder: string,
  page: number,
  pageSize: number,
  q: string,
  scope: "headers" | "all",
  filter: "all" | "unread" | "flagged" | "recent7d"
): Promise<{ total: number; messages: MsgItem[] }> {
  return withImap(access, async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const total = client.mailbox && typeof client.mailbox !== "boolean" ? client.mailbox.exists : 0;
      if (total === 0) return { total: 0, messages: [] };

      let uidsToFetch: number[] | null = null;
      let effectiveTotal = total;

      if (q || filter !== "all") {
        const criteria: Record<string, unknown> = {};
        if (filter === "unread") criteria.seen = false;
        if (filter === "flagged") criteria.flagged = true;
        if (filter === "recent7d") {
          const d = new Date();
          d.setDate(d.getDate() - 7);
          criteria.since = d;
        }
        if (q) {
          criteria.or =
            scope === "all"
              ? [{ subject: q }, { from: q }, { to: q }, { body: q }]
              : [{ subject: q }, { from: q }, { to: q }];
        }
        const found = await client.search(criteria, { uid: true });
        const sorted = (Array.isArray(found) ? found : []).sort((a, b) => b - a);
        effectiveTotal = sorted.length;
        const startIdx = (page - 1) * pageSize;
        uidsToFetch = sorted.slice(startIdx, startIdx + pageSize);
        if (uidsToFetch.length === 0) return { total: effectiveTotal, messages: [] };
      }

      const messages: MsgItem[] = [];
      let range = "";
      if (uidsToFetch) {
        range = uidsToFetch.join(",");
      } else {
        const end = total - (page - 1) * pageSize;
        if (end < 1) return { total: effectiveTotal, messages: [] };
        const start = Math.max(1, end - pageSize + 1);
        range = `${start}:${end}`;
      }

      for await (const msg of client.fetch(
        range,
        { uid: true, envelope: true, flags: true, size: true, internalDate: true },
        { uid: Boolean(uidsToFetch) }
      )) {
        const from = msg.envelope?.from?.[0];
        const fromAddress = from?.address || "";
        const fromName = from?.name || fromAddress || "(Sem remetente)";
        const rawDate = msg.envelope?.date || msg.internalDate;
        messages.push({
          uid: msg.uid,
          fromName,
          fromAddress,
          subject: msg.envelope?.subject || "(Sem assunto)",
          date: rawDate ? new Date(rawDate).toISOString() : "",
          seen: msg.flags?.has("\\Seen") ?? false,
          flagged: msg.flags?.has("\\Flagged") ?? false,
          answered: msg.flags?.has("\\Answered") ?? false,
          size: msg.size || 0,
        });
      }

      messages.sort((a, b) => b.uid - a.uid);
      return { total: effectiveTotal, messages };
    } finally {
      lock.release();
    }
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const account = url.searchParams.get("account") || "";
  const extId = url.searchParams.get("extId") || "";
  const folder = url.searchParams.get("folder") || "INBOX";
  const page = Math.max(1, Number(url.searchParams.get("page") || 1) || 1);
  const q = (url.searchParams.get("q") || "").trim();
  const scope = url.searchParams.get("scope") === "all" ? "all" : "headers";
  const filterRaw = url.searchParams.get("filter") || "all";
  const filter =
    filterRaw === "unread" || filterRaw === "flagged" || filterRaw === "recent7d"
      ? filterRaw
      : "all";

  try {
    if (extId === "__unified__") {
      const primaryAccess = await authorizeMailbox({ owner, domain, account });
      await ensureDatabase();
      const extRows = await db
        .select({ id: externalMailAccounts.id, email: externalMailAccounts.email, label: externalMailAccounts.label })
        .from(externalMailAccounts)
        .where(eq(externalMailAccounts.ownerEmail, primaryAccess.ownerEmail));

      const sources: Array<{
        extId: string;
        email: string;
        label: string;
        colorIndex: number;
        accessPromise: Promise<MailAccess>;
      }> = [
        {
          extId: "",
          email: primaryAccess.email,
          label: "MHost",
          colorIndex: 0,
          accessPromise: Promise.resolve(primaryAccess),
        },
        ...extRows.map((row, idx) => ({
          extId: row.id,
          email: row.email,
          label: row.label || row.email.split("@")[1] || "Externa",
          colorIndex: (idx % 5) + 1,
          accessPromise: authorizeMailbox({ owner, domain, account, extId: row.id }),
        })),
      ];

      const perAccountLimit = Math.min(60, Math.max(25, page * PAGE_SIZE));
      const settled = await Promise.allSettled(
        sources.map(async (src) => {
          const acc = await src.accessPromise;
          const res = await fetchAccountMessages(acc, "INBOX", 1, perAccountLimit, q, scope, filter);
          return {
            total: res.total,
            messages: res.messages.map((m) => ({
              ...m,
              accountExtId: src.extId,
              accountEmail: src.email,
              accountLabel: src.label,
              accountColorIndex: src.colorIndex,
            })),
          };
        })
      );

      let merged: MsgItem[] = [];
      for (const r of settled) {
        if (r.status === "fulfilled") merged = merged.concat(r.value.messages);
      }

      merged.sort((a, b) => (new Date(b.date || 0).getTime() || 0) - (new Date(a.date || 0).getTime() || 0));
      const startIdx = (page - 1) * PAGE_SIZE;
      const paged = merged.slice(startIdx, startIdx + PAGE_SIZE);
      const effectiveTotal = merged.length;

      return NextResponse.json(
        {
          total: effectiveTotal,
          page,
          totalPages: Math.max(1, Math.ceil(effectiveTotal / PAGE_SIZE)),
          messages: paged,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const access = await authorizeMailbox({ owner, domain, account, extId });
    const res = await fetchAccountMessages(access, folder, page, PAGE_SIZE, q, scope, filter);
    return NextResponse.json(
      {
        total: res.total,
        page,
        totalPages: Math.max(1, Math.ceil(res.total / PAGE_SIZE)),
        messages: res.messages,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao listar mensagens";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ error: m }, { status: 400 });
  }
}
