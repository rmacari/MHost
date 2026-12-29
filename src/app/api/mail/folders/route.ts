import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { authorizeMailbox, withImap } from "@/lib/mail-client";

const execFileAsync = promisify(execFile);

const SPECIAL_ORDER: Record<string, number> = {
  "\\Inbox": 0,
  "\\Sent": 1,
  "\\Drafts": 2,
  "\\Junk": 3,
  "\\Trash": 4,
  "\\Archive": 5,
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const account = url.searchParams.get("account") || "";
  const extId = url.searchParams.get("extId") || "";

  try {
    const access = await authorizeMailbox({ owner, domain, account, extId });

    const [folders, quotaInfo] = await Promise.all([
      withImap(access, async (client) => {
        if (access.isExternal) {
          // Fast listing for external IMAP (e.g. Gmail with dozens of labels): avoid STATUS on every folder
          const [list, inboxStatus] = await Promise.all([
            client.list(),
            client.status("INBOX", { messages: true, unseen: true }).catch(() => null),
          ]);
          const inboxObj = inboxStatus && typeof inboxStatus === "object" ? inboxStatus : null;
          return list
            .filter((f) => !f.flags.has("\\Noselect") && f.name !== "]")
            .map((f) => {
              const isInbox = f.specialUse === "\\Inbox" || f.path.toUpperCase() === "INBOX";
              return {
                path: f.path,
                name: f.name,
                specialUse: f.specialUse || (isInbox ? "\\Inbox" : ""),
                messages: isInbox ? (inboxObj?.messages ?? 0) : 0,
                unseen: isInbox ? (inboxObj?.unseen ?? 0) : 0,
              };
            })
            .sort((a, b) => {
              const ao = SPECIAL_ORDER[a.specialUse] ?? 50;
              const bo = SPECIAL_ORDER[b.specialUse] ?? 50;
              if (ao !== bo) return ao - bo;
              return a.path.localeCompare(b.path);
            });
        }
        const list = await client.list({ statusQuery: { messages: true, unseen: true } });
        return list
          .filter((f) => !f.flags.has("\\Noselect") && f.name !== "]")
          .map((f) => ({
            path: f.path,
            name: f.name,
            specialUse: f.specialUse || (f.path.toUpperCase() === "INBOX" ? "\\Inbox" : ""),
            messages: f.status?.messages ?? 0,
            unseen: f.status?.unseen ?? 0,
          }))
          .sort((a, b) => {
            const ao = SPECIAL_ORDER[a.specialUse] ?? 50;
            const bo = SPECIAL_ORDER[b.specialUse] ?? 50;
            if (ao !== bo) return ao - bo;
            return a.path.localeCompare(b.path);
          });
      }),
      access.isExternal
        ? Promise.resolve({ quota: "external", diskUsedMb: 0 })
        : Promise.all([
            execFileAsync("/usr/local/hestia/bin/v-list-mail-account", [access.owner, access.domain, access.account, "json"], { timeout: 6000 })
              .then(({ stdout }) => {
                const j = JSON.parse(stdout || "{}") as Record<string, { QUOTA?: string; U_DISK?: string }>;
                const info = j[access.account] || Object.values(j)[0];
                return { quota: info?.QUOTA || "unlimited", diskUsedMb: Number(info?.U_DISK || 0) || 0 };
              })
              .catch(() => ({ quota: "unlimited", diskUsedMb: 0 })),
            execFileAsync("du", ["-sm", `/home/${access.owner}/mail/${access.domain}/${access.account}`], { timeout: 5000 })
              .then(({ stdout }) => Number(stdout.trim().split(/\s+/)[0]) || 0)
              .catch(() => 0),
          ]).then(([hestiaInfo, liveMb]) => ({
            quota: hestiaInfo.quota,
            diskUsedMb: liveMb > 0 ? liveMb : hestiaInfo.diskUsedMb,
          })),
    ]);

    const canGlobalBlock = !access.isExternal && (access.ctx.effectiveRole === "admin" || access.ctx.actorRole === "admin");
    return NextResponse.json(
      { email: access.email, isExternal: access.isExternal, role: access.ctx.effectiveRole, canGlobalBlock, folders, quota: quotaInfo },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao listar pastas";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ error: m }, { status: 400 });
  }
}
