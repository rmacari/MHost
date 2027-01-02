import { simpleParser } from "mailparser";
import { NextResponse } from "next/server";
import { authorizeMailbox, withImap } from "@/lib/mail-client";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const owner = url.searchParams.get("owner") || "";
  const domain = url.searchParams.get("domain") || "";
  const account = url.searchParams.get("account") || "";
  const extId = url.searchParams.get("extId") || "";
  const folder = url.searchParams.get("folder") || "INBOX";
  const uid = Number(url.searchParams.get("uid") || 0);
  const downloadIdx = url.searchParams.get("download");
  const autoRead = url.searchParams.get("autoRead") !== "0";

  if (!Number.isInteger(uid) || uid <= 0) {
    return NextResponse.json({ error: "UID inválido" }, { status: 400 });
  }

  try {
    const access = await authorizeMailbox({ owner, domain, account, extId });

    const rawBuffer = await withImap(access, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        const dl = await client.download(String(uid), undefined, { uid: true });
        const chunks: Buffer[] = [];
        if (dl.content) {
          for await (const chunk of dl.content) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
        }
        // Mark as seen automatically on read (unless just downloading attachment)
        if (downloadIdx === null && autoRead) {
          await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true }).catch(() => {});
        }
        return Buffer.concat(chunks);
      } finally {
        lock.release();
      }
    });

    const parsed = await simpleParser(rawBuffer);

    if (downloadIdx !== null) {
      const idx = Number(downloadIdx);
      if (!Number.isInteger(idx) || idx < 0) {
        return NextResponse.json({ error: "Índice de anexo inválido" }, { status: 400 });
      }
      const att = parsed.attachments[idx];
      if (!att) return NextResponse.json({ error: "Anexo não encontrado" }, { status: 404 });
      const safeName = (att.filename || `anexo-${idx + 1}`).replace(/[^\w.-]/g, "_");
      const rawMime = (att.contentType || "application/octet-stream").replace(/[\r\n\0]+/g, "").split(";")[0].trim().toLowerCase();
      const safeMime = /(html|svg|javascript|xml|xhtml)/i.test(rawMime) || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(rawMime)
        ? "application/octet-stream"
        : rawMime;
      return new NextResponse(new Uint8Array(att.content), {
        status: 200,
        headers: {
          "Content-Type": safeMime,
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    }

    const fromVal = parsed.from?.value?.[0];
    const toList = Array.isArray(parsed.to)
      ? parsed.to.flatMap((t) => t.value.map((v) => v.address || v.name))
      : parsed.to?.value?.map((v) => v.address || v.name) || [];
    const ccList = Array.isArray(parsed.cc)
      ? parsed.cc.flatMap((t) => t.value.map((v) => v.address || v.name))
      : parsed.cc?.value?.map((v) => v.address || v.name) || [];

    const mdnHeader = parsed.headers.get("disposition-notification-to") || parsed.headers.get("return-receipt-to");
    let readReceiptTo = "";
    if (typeof mdnHeader === "string") {
      const m = mdnHeader.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
      readReceiptTo = m ? m[0].toLowerCase() : "";
    } else if (mdnHeader && typeof mdnHeader === "object" && "value" in mdnHeader) {
      const vals = (mdnHeader as { value?: Array<{ address?: string }> }).value;
      readReceiptTo = (vals?.[0]?.address || "").toLowerCase();
    }

    const htmlBody = typeof parsed.html === "string" ? parsed.html : "";
    const htmlLower = htmlBody.toLowerCase();
    const visibleAttachments = parsed.attachments
      .map((a, idx) => ({ a, idx }))
      .filter(({ a }) => {
        const isImage = (a.contentType || "").toLowerCase().startsWith("image/");
        const isInlineImg = a.contentDisposition === "inline" && isImage;
        const cleanCid = (a.cid || "").replace(/^<|>$/g, "").trim().toLowerCase();
        const cleanName = (a.filename || "").trim().toLowerCase();
        const hasCidInHtml = Boolean(
          htmlLower &&
            ((cleanCid && (htmlLower.includes(`cid:${cleanCid}`) || htmlLower.includes(cleanCid))) ||
              (isImage && cleanName && htmlLower.includes(`cid:${cleanName}`)))
        );
        const isRelatedImg = Boolean(a.related && isImage);
        return !(isInlineImg || hasCidInHtml || isRelatedImg);
      })
      .map(({ a, idx }) => ({
        index: idx,
        filename: a.filename || `anexo-${idx + 1}`,
        contentType: a.contentType,
        size: a.size,
      }));

    return NextResponse.json(
      {
        uid,
        messageId: parsed.messageId || "",
        subject: parsed.subject || "(Sem assunto)",
        fromName: fromVal?.name || fromVal?.address || "(Sem remetente)",
        fromAddress: fromVal?.address || "",
        readReceiptTo,
        to: toList.filter(Boolean),
        cc: ccList.filter(Boolean),
        date: parsed.date ? parsed.date.toISOString() : "",
        html: htmlBody,
        text: parsed.text || "",
        attachments: visibleAttachments,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const m = err instanceof Error ? err.message : "Erro ao abrir mensagem";
    if (m === "UNAUTHENTICATED") return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    if (m === "FORBIDDEN") return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
    return NextResponse.json({ error: m }, { status: 400 });
  }
}
