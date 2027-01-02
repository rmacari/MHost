import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { getMailSession } from "@/lib/mail-session";

const LANG_NAMES: Record<string, string> = {
  en: "Inglês",
  pt: "Português",
  es: "Espanhol",
  fr: "Francês",
  de: "Alemão",
  it: "Italiano",
  nl: "Holandês",
  ru: "Russo",
  zh: "Chinês",
  "zh-CN": "Chinês",
  ja: "Japonês",
  ko: "Coreano",
  ar: "Árabe",
};

function chunkText(input: string, maxLen = 3200): string[] {
  const chunks: string[] = [];
  let rest = input;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf("\n", maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf(" ", maxLen);
    if (cut < maxLen * 0.4) cut = maxLen;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function translateChunk(q: string, tl: string): Promise<{ text: string; detected: string }> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Falha no tradutor (HTTP ${res.status})`);
  const data = (await res.json().catch(() => null)) as [Array<[string, string]>, unknown, string] | null;
  const translated = Array.isArray(data?.[0])
    ? data[0].map((part) => (Array.isArray(part) ? String(part[0] || "") : "")).join("")
    : q;
  const detected = typeof data?.[2] === "string" ? data[2] : "auto";
  return { text: translated, detected };
}

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  const mailSession = ctx ? null : await getMailSession();
  if (!ctx && !mailSession) return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });

  try {
    const body = (await req.json().catch(() => ({}))) as { subject?: string; text?: string; targetLang?: string };
    const tl = ["pt", "en", "es", "fr"].includes(body.targetLang || "") ? body.targetLang! : "pt";
    const subjectRaw = String(body.subject || "").trim().slice(0, 500);
    const textRaw = String(body.text || "").trim().slice(0, 16000);

    if (!subjectRaw && !textRaw) {
      return NextResponse.json({ ok: false, error: "Sem conteúdo para traduzir." }, { status: 400 });
    }

    let detectedCode = "auto";
    let translatedSubject = subjectRaw;
    if (subjectRaw) {
      const s = await translateChunk(subjectRaw, tl);
      translatedSubject = s.text;
      if (s.detected && s.detected !== "auto") detectedCode = s.detected;
    }

    let translatedText = "";
    if (textRaw) {
      const parts = chunkText(textRaw, 3200);
      const out: string[] = [];
      for (const p of parts) {
        const r = await translateChunk(p, tl);
        out.push(r.text);
        if (detectedCode === "auto" && r.detected && r.detected !== "auto") detectedCode = r.detected;
      }
      translatedText = out.join("");
    }

    return NextResponse.json({
      ok: true,
      subject: translatedSubject,
      text: translatedText,
      detectedLang: LANG_NAMES[detectedCode] || detectedCode.toUpperCase(),
      targetLang: LANG_NAMES[tl] || tl.toUpperCase(),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Erro ao traduzir mensagem." },
      { status: 500 }
    );
  }
}
