import { spawn } from "node:child_process";
import dns from "node:dns/promises";

export type InspectLocale = "pt-BR" | "en" | "es";

export function normalizeLocale(raw?: string | null): InspectLocale {
  const v = (raw || "").toLowerCase();
  if (v.startsWith("en")) return "en";
  if (v.startsWith("es")) return "es";
  return "pt-BR";
}

interface BrandRule {
  name: string;
  patterns: RegExp[];
  officialRoots: string[];
}

const BRAND_RULES: BrandRule[] = [
  { name: "Bradesco", patterns: [/\bbradesco\b/i, /\bbradescard\b/i, /\baeternum\b/i], officialRoots: ["bradesco.com.br", "bradescard.com.br", "bradescoseguros.com.br", "banco.bradesco"] },
  { name: "Itaú", patterns: [/\bita[uú]\b/i, /\bpersonnalit[eé]\b/i, /\bitaucard\b/i], officialRoots: ["itau.com.br", "itau-unibanco.com.br", "itaucard.com.br"] },
  { name: "Santander", patterns: [/\bsantander\b/i], officialRoots: ["santander.com.br", "santander.pt", "santander.es", "santander.com", "gruposantander.com"] },
  { name: "Nubank", patterns: [/\bnubank\b/i, /\bnu\s+pagamentos\b/i], officialRoots: ["nubank.com.br", "nu.com.mx", "nu.com.co"] },
  { name: "Banco do Brasil", patterns: [/\bbanco\s+do\s+brasil\b/i, /\bourocard\b/i], officialRoots: ["bb.com.br"] },
  { name: "Caixa Econômica", patterns: [/\bcaixa\s+econ[oô]mica\b/i, /\bcaixa\s+tem\b/i], officialRoots: ["caixa.gov.br", "caixa.com.br"] },
  { name: "Banco Inter", patterns: [/\bbanco\s+inter\b/i], officialRoots: ["bancointer.com.br", "inter.co"] },
  { name: "C6 Bank", patterns: [/\bc6\s+bank\b/i], officialRoots: ["c6bank.com.br", "c6bank.com"] },
  { name: "BTG Pactual", patterns: [/\bbtg\s+pactual\b/i], officialRoots: ["btgpactual.com"] },
  { name: "PicPay", patterns: [/\bpicpay\b/i], officialRoots: ["picpay.com"] },
  { name: "Mercado Livre / Pago", patterns: [/\bmercado\s*livre\b/i, /\bmercado\s*libre\b/i, /\bmercado\s*pago\b/i], officialRoots: ["mercadolivre.com.br", "mercadolibre.com", "mercadopago.com.br", "mercadopago.com", "mercadolibre.com.ar", "mercadolibre.com.mx"] },
  { name: "PagBank / PagSeguro", patterns: [/\bpagbank\b/i, /\bpagseguro\b/i], officialRoots: ["pagseguro.uol.com.br", "pagbank.com.br", "uol.com.br"] },
  { name: "Receita Federal", patterns: [/\breceita\s+federal\b/i, /\bmalha\s+fina\b/i], officialRoots: ["receita.fazenda.gov.br", "gov.br"] },
  { name: "Gov.br", patterns: [/\bgov\.br\b/i], officialRoots: ["gov.br"] },
  { name: "Correios", patterns: [/\bcorreios\b/i], officialRoots: ["correios.com.br"] },
  { name: "Correos", patterns: [/\bcorreos\b/i], officialRoots: ["correos.es"] },
  { name: "Serasa", patterns: [/\bserasa\b/i], officialRoots: ["serasa.com.br", "serasaexperian.com.br", "serasaconsumidor.com.br"] },
  { name: "Localiza", patterns: [/\blocaliza\b/i], officialRoots: ["localiza.com", "localiza.com.br"] },
  { name: "Autoridade Tributária", patterns: [/\bautoridade\s+tribut[aá]ria\b/i, /\bportal\s+das\s+finan[cç]as\b/i], officialRoots: ["at.gov.pt", "portaldasfinancas.gov.pt", "gov.pt"] },
  { name: "Segurança Social", patterns: [/\bseguran[cç]a\s+social\b/i], officialRoots: ["seg-social.pt", "gov.pt"] },
  { name: "Millennium BCP", patterns: [/\bmillennium\s*bcp\b/i], officialRoots: ["millenniumbcp.pt"] },
  { name: "BBVA", patterns: [/\bbbva\b/i], officialRoots: ["bbva.es", "bbva.com", "bbva.mx", "bbva.com.ar"] },
  { name: "CaixaBank", patterns: [/\bcaixabank\b/i], officialRoots: ["caixabank.es", "caixabank.com"] },
  { name: "Agencia Tributaria", patterns: [/\bagencia\s+tributaria\b/i], officialRoots: ["agenciatributaria.es", "agenciatributaria.gob.es"] },
  { name: "IRS", patterns: [/\binternal\s+revenue\s+service\b/i], officialRoots: ["irs.gov"] },
  { name: "Chase", patterns: [/\bchase\s+bank\b/i, /\bjpmorgan\s+chase\b/i], officialRoots: ["chase.com", "jpmorgan.com"] },
  { name: "Bank of America", patterns: [/\bbank\s+of\s+america\b/i], officialRoots: ["bankofamerica.com", "bofa.com"] },
  { name: "PayPal", patterns: [/\bpaypal\b/i], officialRoots: ["paypal.com", "paypal.com.br"] },
  { name: "Apple", patterns: [/\bapple\s+id\b/i, /\bicloud\b/i, /\bapp\s+store\b/i], officialRoots: ["apple.com", "icloud.com"] },
  { name: "Microsoft", patterns: [/\bmicrosoft\s+account\b/i, /\boffice\s*365\b/i], officialRoots: ["microsoft.com", "live.com", "outlook.com", "office.com"] },
  { name: "Amazon", patterns: [/\bamazon\s+prime\b/i, /\bamazon\.com\b/i], officialRoots: ["amazon.com", "amazon.com.br", "amazon.es", "amazon.co.uk"] },
  { name: "Netflix", patterns: [/\bnetflix\b/i], officialRoots: ["netflix.com"] },
  { name: "DHL", patterns: [/\bdhl\s+express\b/i], officialRoots: ["dhl.com", "dhl.de"] },
  { name: "Visa / Mastercard", patterns: [/\bvisa\s+infinite\b/i, /\bmastercard\s+black\b/i], officialRoots: ["visa.com", "visa.com.br", "mastercard.com", "bradesco.com.br", "itau.com.br", "santander.com.br", "bb.com.br", "nubank.com.br", "btgpactual.com", "c6bank.com.br", "caixa.gov.br", "inter.co"] },
];

const LURE_PATTERNS: Array<{ re: RegExp; label: Record<InspectLocale, string> }> = [
  // PT
  { re: /limite\s+aprovado|cr[eé]dito\s+pr[eé]-?aprovado/i, label: { "pt-BR": "Limite/Crédito Aprovado", en: "Approved Limit", es: "Límite Aprobado" } },
  { re: /convite\s+exclusivo|voc[eê]\s+foi\s+selecionado/i, label: { "pt-BR": "Convite Exclusivo", en: "Exclusive Invite", es: "Invitación Exclusiva" } },
  { re: /pend[eê]ncia\s+(no\s+)?cpf|regularize\s+(hoje|agora|seu\s+cpf)/i, label: { "pt-BR": "Pendência CPF / Urgência", en: "Tax ID Urgency", es: "Urgencia Fiscal" } },
  { re: /conta\s+(foi\s+)?(suspensa|bloqueada)|evite\s+o\s+bloqueio/i, label: { "pt-BR": "Conta Suspensa / Bloqueio", en: "Account Suspended", es: "Cuenta Suspendida" } },
  { re: /resgate\s+(seus\s+)?pontos|pontos\s+(a\s+)?expirar/i, label: { "pt-BR": "Resgate de Pontos", en: "Points Expiration", es: "Canje de Puntos" } },
  { re: /fatura\s+(vencida|em\s+aberto)|boleto\s+em\s+atraso/i, label: { "pt-BR": "Fatura / Boleto Vencido", en: "Overdue Invoice", es: "Factura Vencida" } },
  // EN
  { re: /approved\s+limit|pre-?approved\s+credit|exclusive\s+invitation/i, label: { "pt-BR": "Isca de Crédito/Convite", en: "Credit/Invite Lure", es: "Señuelo de Crédito" } },
  { re: /account\s+(has\s+been\s+)?(suspended|locked|restricted)|verify\s+your\s+(account|identity)/i, label: { "pt-BR": "Verificação/Bloqueio de Conta", en: "Account Verification/Suspension", es: "Suspensión de Cuenta" } },
  { re: /urgent\s+action\s+required|unusual\s+activity|password\s+expires/i, label: { "pt-BR": "Ação Urgente", en: "Urgent Action Required", es: "Acción Urgente" } },
  // ES
  { re: /l[ií]mite\s+aprobado|invitaci[oó]n\s+exclusiva|ha\s+sido\s+seleccionado/i, label: { "pt-BR": "Isca de Crédito/Convite", en: "Credit/Invite Lure", es: "Límite/Invitación Exclusiva" } },
  { re: /cuenta\s+(ha\s+sido\s+)?(suspendida|bloqueada)|verifique\s+su\s+cuenta|evite\s+el\s+bloqueo/i, label: { "pt-BR": "Conta Suspensa", en: "Account Suspended", es: "Cuenta Suspendida/Bloqueada" } },
  { re: /acci[oó]n\s+urgente|actividad\s+inusual|factura\s+vencida/i, label: { "pt-BR": "Ação Urgente / Fatura", en: "Urgent Action / Invoice", es: "Acción Urgente / Factura" } },
  // Customs, judicial, inheritance/lottery, BEC (PT / EN / ES)
  { re: /encomenda\s+retida|taxa\s+alfandeg[aá]ria|package\s+held\s+at\s+customs|delivery\s+fee|paquete\s+retenido|arancel/i, label: { "pt-BR": "Golpe de Alfândega/Entrega", en: "Customs/Delivery Scam", es: "Estafa de Aduana/Envío" } },
  { re: /intima[cç][aã]o\s+judicial|protesto\s+em\s+cart[oó]rio|court\s+summons|citaci[oó]n\s+judicial/i, label: { "pt-BR": "Intimação/Cobrança Falsa", en: "Fake Legal Summons", es: "Citación Judicial Falsa" } },
  { re: /unclaimed\s+funds|lottery\s+winner|inheritance\s+fund|pr[eê]mio\s+n[aã]o\s+resgatado|ganador\s+de\s+loter[ií]a|double\s+your\s+bitcoin/i, label: { "pt-BR": "Golpe de Herança/Loteria", en: "Lottery/Inheritance Scam", es: "Estafa de Lotería/Herencia" } },
  { re: /urgent\s+wire\s+transfer|updated\s+bank\s+details|buy\s+gift\s+cards|altera[cç][aã]o\s+de\s+dados\s+banc[aá]rios|cambio\s+de\s+cuenta\s+bancaria/i, label: { "pt-BR": "Fraude Financeira (BEC)", en: "BEC / Wire Transfer Fraud", es: "Fraude Bancario (BEC)" } },
];

const EXTORTION_PATTERNS: RegExp[] = [
  /gain(ed)?\s+(a\s+)?(total|full)\s+access\s+to\s+(all\s+)?your\s+devices/i,
  /bought\s+(an?\s+)?exclusive\s+access\s+from\s+hackers/i,
  /observing\s+your\s+internet\s+activities|under\s+close\s+monitoring/i,
  /session\s+cookies.*(webcam|clip|video|bitcoin|btc)|nasty\s+clip|no\s+point\s+in\s+calling\s+police/i,
  /recorded\s+(you|your\s+screen|your\s+webcam)|expose\s+your\s+(secrets|videos|contacts)/i,
  /my\s+bitcoin\s+wallet|transactions?\s+with\s+bitcoins|countdown\s+begins\s+now/i,
  /acesso\s+total\s+aos\s+seus\s+dispositivos|gravei\s+(voc[eê]|sua\s+webcam|sua\s+tela)|v[ií]deo\s+[ií]ntimo|divulgar\s+para\s+(todos\s+os\s+)?seus\s+contatos/i,
  /acceso\s+total\s+a\s+tus\s+dispositivos|grab[eé]\s+tu\s+(c[aá]mara|webcam|pantalla)|video\s+[ií]ntimo|enviar\s+a\s+todos\s+tus\s+contactos/i,
  /\bpegasus\b.*(bitcoin|btc|wallet|carteira|billetera|horas|hours)/i,
];

const CRYPTO_WALLET_RE = /\b(bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40}|T[A-Za-z1-9]{33})\b/;
const WEBMAIL_PHISH_RE = /(mailbox\s+is\s+(almost\s+)?full|quota\s+exceeded|password\s+(will\s+)?expire|validate\s+your\s+webmail|caixa\s+de\s+entrada\s+cheia|sua\s+senha\s+expira|buz[oó]n\s+lleno|contrase[nñ]a\s+expirar[aá])/i;
const DANGEROUS_EXT_RE = /\.(html?|svg|iso|img|exe|scr|bat|cmd|js|vbs|hta|lnk|pif|msi)$/i;
const HEX_SUBJECT_RE = /^\s*\[?[0-9A-F]{6,10}\]?\s*$/i;

const GENERIC_SENDER_RE = /^(atendimento(\s+ao)?\s+cliente|central(\s+de\s+atendimento)?|suporte|financeiro|seguran[cç]a|notifica[cç][aã]o|customer\s+(service|support)|billing|security\s+team|atenci[oó]n\s+al\s+cliente|soporte|noreply|no-reply)$/i;
const HIGH_RISK_TLDS = new Set(["top", "xyz", "click", "cfd", "icu", "buzz", "sbs", "loan", "work", "gq", "tk", "ml", "cf", "rest", "cam"]);
const BULK_TRACKER_RE = /(ct\.sendgrid\.net|mandrillapp\.com|mailgun\.org|list-manage\.com|awstrack\.me|hubspotlinks\.com|click\.pstmrk\.it)$/i;

export function scanRspamcQuick(buf: Buffer): Promise<{ score: number; symbols: string[] } | null> {
  return new Promise((resolve) => {
    const child = spawn("rspamc", ["--json"], { stdio: ["pipe", "pipe", "ignore"] });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* ignore */ }
      resolve(null);
    }, 3000);
    child.stdout.on("data", (d) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
    child.on("error", () => { clearTimeout(timer); resolve(null); });
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          score?: number;
          symbols?: Record<string, { name?: string; score?: number }>;
        };
        const score = Math.round(Number(parsed.score || 0) * 10) / 10;
        const symbols = Object.values(parsed.symbols || {})
          .filter((s) => Number(s.score || 0) > 0.5 && s.name)
          .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))
          .slice(0, 4)
          .map((s) => String(s.name));
        resolve({ score, symbols });
      } catch {
        resolve(null);
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(buf);
  });
}

export async function checkSpamhausDbl(domains: string[]): Promise<string[]> {
  const unique = [...new Set(domains.map((d) => d.trim().toLowerCase()).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))].slice(0, 5);
  const hits: string[] = [];
  await Promise.all(
    unique.map(async (dom) => {
      try {
        const res = await Promise.race([
          dns.resolve4(`${dom}.dbl.spamhaus.org`),
          new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error("timeout")), 1500)),
        ]);
        // Ignore Spamhaus error/rate-limit codes 127.255.255.*
        const listed = res.some((ip) => ip.startsWith("127.0.1.") && ip !== "127.0.1.255");
        if (listed) hits.push(dom);
      } catch {
        // NXDOMAIN = clean, or timeout
      }
    })
  );
  return hits;
}

export async function lookupDomainAgeDays(rootDom: string): Promise<number | null> {
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(rootDom)) return null;
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(rootDom)}`, {
      headers: { Accept: "application/rdap+json" },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { events?: Array<{ eventAction?: string; eventDate?: string }> };
    const reg = (data.events || []).find((e) => e.eventAction === "registration" && e.eventDate);
    if (!reg?.eventDate) return null;
    const ms = Date.now() - Date.parse(reg.eventDate);
    if (!Number.isFinite(ms) || ms < 0) return null;
    return Math.floor(ms / 86400_000);
  } catch {
    return null;
  }
}

export interface ForensicInput {
  locale: InspectLocale;
  fromName: string;
  fromEmail: string;
  fromDomain: string;
  fromRoot: string;
  subject: string;
  plainText: string;
  htmlBody?: string;
  attachmentNames?: string[];
  inlineImageNames?: string[];
  hiddenTextChars?: number;
  rawTextLen?: number;
  isWhitelisted?: boolean;
  returnPath: string;
  returnPathMatches: boolean;
  replyTo: string;
  replyDomainMismatch: boolean;
  spf: "pass" | "fail" | "softfail" | "none";
  dkim: "pass" | "fail" | "softfail" | "none";
  dmarc: "pass" | "fail" | "softfail" | "none";
  links: Array<{ domain: string; status: "official" | "external" | "suspicious"; reason: string }>;
  rspamd: { score: number; symbols: string[] } | null;
  domainAgeDays: number | null;
  dnsblHits: string[];
}

export function evaluateForensics(inp: ForensicInput) {
  const L = inp.locale;
  if (inp.isWhitelisted && inp.spf !== "fail" && inp.dkim !== "fail" && inp.dmarc !== "fail") {
    return {
      verdict: "safe" as const,
      riskScore: 0,
      impersonatedBrand: "",
      alerts: [] as string[],
      hint:
        L === "en"
          ? `Sender (${inp.fromEmail || inp.fromDomain}) is in your global Whitelist.`
          : L === "es"
            ? `Remitente (${inp.fromEmail || inp.fromDomain}) permitido en su lista blanca global.`
            : `Remetente (${inp.fromEmail || inp.fromDomain}) liberado na sua Whitelist global.`,
    };
  }
  const alerts: string[] = [];
  let risk = 0;

  // 1. Technical auth
  if (inp.spf === "fail") {
    risk += 35;
    alerts.push(L === "en" ? "SPF failed: sending server is not authorized by the sender domain." : L === "es" ? "SPF falló: el servidor de envío no está autorizado por el dominio remitente." : "SPF falhou: o servidor que enviou não está autorizado pelo domínio remetente.");
  } else if (inp.spf === "softfail") {
    risk += 12;
  }
  if (inp.dkim === "fail") {
    risk += 30;
    alerts.push(L === "en" ? "DKIM signature is invalid or tampered." : L === "es" ? "Firma DKIM inválida o alterada." : "Assinatura DKIM inválida ou adulterada.");
  }
  if (inp.dmarc === "fail") {
    risk += 35;
    alerts.push(L === "en" ? "DMARC policy failed (likely sender spoofing)." : L === "es" ? "Política DMARC falló (posible suplantación de remitente)." : "Política DMARC falhou (possível falsificação de remetente).");
  } else if (inp.dmarc === "none") {
    risk += 10;
  }
  if (inp.spf === "none" && inp.dkim === "none") {
    risk += 20;
    alerts.push(L === "en" ? "No SPF/DKIM authentication headers found." : L === "es" ? "Sin encabezados de autenticación SPF/DKIM." : "Sem cabeçalhos de autenticação SPF/DKIM.");
  }
  if (inp.replyDomainMismatch) {
    risk += 25;
    alerts.push(L === "en" ? `Reply-To points to a different domain (${inp.replyTo}).` : L === "es" ? `Reply-To apunta a otro dominio (${inp.replyTo}).` : `Reply-To aponta para outro domínio (${inp.replyTo}).`);
  }
  if (!inp.returnPathMatches && inp.spf !== "pass") {
    risk += 15;
    alerts.push(L === "en" ? `Return-Path domain mismatch (${inp.returnPath}).` : L === "es" ? `Return-Path no coincide (${inp.returnPath}).` : `Return-Path divergente (${inp.returnPath}).`);
  }

  // 2. Extortion / Sextortion / Crypto wallet & Social engineering lures (scan up to 15k chars)
  const headText = `${inp.fromName} ${inp.subject}`;
  const fullSample = `${headText}\n${inp.plainText.slice(0, 15000)}`;
  const extortionHits = EXTORTION_PATTERNS.filter((re) => re.test(fullSample)).length;
  const walletMatch = fullSample.match(CRYPTO_WALLET_RE);
  if (extortionHits > 0) {
    risk += 65;
    alerts.unshift(
      L === "en"
        ? "Digital extortion / sextortion scam detected (fake device compromise or blackmail threat)."
        : L === "es"
          ? "Estafa de extorsión / chantaje digital detectada (falsa invasión de dispositivos)."
          : "Golpe de extorsão / chantagem digital detectado (falsa invasão de dispositivos ou ameaça)."
    );
  }
  if (walletMatch && (extortionHits > 0 || /bitcoin|btc|usdt|crypto|wallet|carteira|billetera|transfer|hours|horas/i.test(fullSample))) {
    risk += 35;
    alerts.unshift(
      L === "en"
        ? `Cryptocurrency wallet address detected in payment/threat context (${walletMatch[1].slice(0, 14)}…).`
        : L === "es"
          ? `Dirección de billetera cripto detectada en contexto de amenaza/pago (${walletMatch[1].slice(0, 14)}…).`
          : `Endereço de carteira cripto/Bitcoin detectado em contexto de ameaça ou pagamento (${walletMatch[1].slice(0, 14)}…).`
    );
  }

  // Spoofed email inside display name
  const displayEmailM = inp.fromName.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i);
  if (displayEmailM && inp.fromEmail && displayEmailM[0].toLowerCase() !== inp.fromEmail) {
    risk += 55;
    alerts.unshift(
      L === "en"
        ? `Spoofed sender name contains a different email (${displayEmailM[0]}) than the actual sender (${inp.fromEmail}).`
        : L === "es"
          ? `El nombre visible contiene otro correo (${displayEmailM[0]}) distinto al remitente real (${inp.fromEmail}).`
          : `Nome do remetente exibe outro e-mail (${displayEmailM[0]}) diferente do remetente real (${inp.fromEmail}).`
    );
  }

  // Hidden white-on-white / invisible HTML text (Bayes Poisoning / Hashbusting)
  // Compare against actual visible text (cleanTextLen) so HTML-only newsletters with responsive display:none never false-positive
  const cleanTextLen = inp.plainText.replace(/\s+/g, "").length;
  const hiddenChars = inp.hiddenTextChars || 0;
  if ((hiddenChars >= 500 && cleanTextLen < 80) || (hiddenChars >= 6000 && hiddenChars > cleanTextLen * 2)) {
    risk += 65;
    alerts.unshift(
      L === "en"
        ? `Hidden/invisible HTML text detected (${hiddenChars.toLocaleString("en-US")} chars) — Bayes Poisoning technique used to evade spam filters.`
        : L === "es"
          ? `Texto HTML oculto/invisible detectado (${hiddenChars.toLocaleString("es-ES")} caracteres) — técnica de Bayes Poisoning para evadir filtros.`
          : `Texto oculto/invisível detectado no HTML (${hiddenChars.toLocaleString("pt-BR")} caracteres) — técnica de Bayes Poisoning usada por golpes para enganar filtros anti-spam.`
    );
  }

  // Image-only scam / sextortion evasion (near-empty text + embedded inline image)
  const inlineImgs = inp.inlineImageNames || [];
  if (cleanTextLen < 40 && inlineImgs.length > 0) {
    const hasRandomHexImg = inlineImgs.some((n) => /^[a-f0-9]{8,}\.(png|jpe?g|gif|webp)$/i.test(n.trim()));
    risk += hasRandomHexImg ? 55 : 40;
    alerts.unshift(
      L === "en"
        ? `Image-only email with no real text (${inlineImgs[0]}) — classic sextortion/phishing technique used to evade spam filters.`
        : L === "es"
          ? `Correo sin texto real que contiene solo una imagen incrustada (${inlineImgs[0]}) — técnica clásica de sextorsión/phishing para evadir filtros.`
          : `E-mail sem texto real contendo apenas imagem embutida (${inlineImgs[0]}) — técnica clássica usada por golpes/sextortion para burlar filtros anti-spam.`
    );
  }

  // Random hex subject (botnet obfuscation)
  if (HEX_SUBJECT_RE.test(inp.subject)) {
    risk += 15;
    alerts.push(
      L === "en"
        ? `Random hexadecimal subject ("${inp.subject.trim()}") — common spam/extortion evasion pattern.`
        : L === "es"
          ? `Asunto hexadecimal aleatorio ("${inp.subject.trim()}") — patrón frecuente de evasión en spam/extorsión.`
          : `Assunto hexadecimal aleatório ("${inp.subject.trim()}") — técnica comum para burlar filtros de spam/extorsão.`
    );
  }

  // Webmail / mailbox quota phishing
  if (WEBMAIL_PHISH_RE.test(fullSample) && inp.links.some((l) => l.status !== "official")) {
    risk += 45;
    alerts.push(
      L === "en"
        ? "Webmail / password-expiry phishing lure with external link."
        : L === "es"
          ? "Phishing de buzón lleno / vencimiento de contraseña con enlace externo."
          : "Phishing de caixa cheia / senha expirando com link externo suspeito."
    );
  }

  // Dangerous attachments
  const badAtts = (inp.attachmentNames || []).filter((n) => DANGEROUS_EXT_RE.test(n.trim()));
  if (badAtts.length > 0) {
    risk += 45;
    alerts.unshift(
      L === "en"
        ? `High-risk attachment type detected: ${badAtts.slice(0, 3).join(", ")}.`
        : L === "es"
          ? `Tipo de archivo adjunto de alto riesgo detectado: ${badAtts.slice(0, 3).join(", ")}.`
          : `Anexo de alto risco detectado (${badAtts.slice(0, 3).join(", ")}) — formato comum em phishing/malware.`
    );
  }

  // Mismatched href vs visible URL text in HTML
  if (inp.htmlBody) {
    const aRe = /<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = aRe.exec(inp.htmlBody)) !== null) {
      const hrefUrl = m[1];
      const visText = m[2].replace(/<[^>]+>/g, "").trim();
      const visUrlM = visText.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i);
      if (visUrlM) {
        try {
          const realHost = new URL(hrefUrl).hostname.toLowerCase().replace(/^www\./, "");
          const visHost = visUrlM[1].toLowerCase().replace(/^www\./, "");
          if (realHost !== visHost && !realHost.endsWith(`.${visHost}`)) {
            risk += 55;
            alerts.unshift(
              L === "en"
                ? `Deceptive link detected: displays "${visHost}" but actually points to "${realHost}".`
                : L === "es"
                  ? `Enlace engañoso detectado: muestra "${visHost}" pero apunta realmente a "${realHost}".`
                  : `Link camuflado detectado: exibe "${visHost}" mas aponta na prática para "${realHost}".`
            );
            break;
          }
        } catch { /* ignore */ }
      }
    }
  }

  // Punycode / Homograph attack
  if (inp.fromDomain.includes("xn--") || inp.links.some((l) => l.domain.includes("xn--"))) {
    risk += 45;
    alerts.unshift(
      L === "en"
        ? "Internationalized Punycode domain (xn--) detected — possible lookalike homograph attack."
        : L === "es"
          ? "Dominio Punycode (xn--) detectado — posible ataque homográfico de suplantación."
          : "Domínio Punycode (xn--) detectado — possível golpe de caracteres visuais falsificados."
    );
  }

  const sampleBody = fullSample.slice(0, 4000);
  const matchedLures = LURE_PATTERNS.filter((p) => p.re.test(sampleBody)).map((p) => p.label[L]);
  const genericSender = GENERIC_SENDER_RE.test(inp.fromName.trim());
  if (matchedLures.length > 0) {
    risk += genericSender ? 22 : 12;
    const lureList = [...new Set(matchedLures)].slice(0, 3).join(", ");
    alerts.push(
      L === "en"
        ? `Social engineering / financial lure detected: ${lureList}${genericSender ? ` with generic sender ("${inp.fromName}")` : ""}.`
        : L === "es"
          ? `Ingeniería social / señuelo financiero detectado: ${lureList}${genericSender ? ` con remitente genérico ("${inp.fromName}")` : ""}.`
          : `Engenharia social / isca financeira detectada: ${lureList}${genericSender ? ` com remetente genérico ("${inp.fromName}")` : ""}.`
    );
  }

  // 3. Brand Impersonation
  const matchedBrands: string[] = [];
  for (const b of BRAND_RULES) {
    const inHeader = b.patterns.some((re) => re.test(headText));
    const inBodyWithLure = matchedLures.length > 0 && b.patterns.some((re) => re.test(sampleBody));
    if (inHeader || inBodyWithLure) {
      const isOfficial = b.officialRoots.some((o) => inp.fromRoot === o || inp.fromDomain.endsWith(`.${o}`));
      if (!isOfficial) matchedBrands.push(b.name);
    }
  }
  const impersonatedBrand = matchedBrands.slice(0, 2).join(" / ");
  if (impersonatedBrand && inp.fromDomain) {
    risk += 55;
    alerts.unshift(
      L === "en"
        ? `Brand impersonation detected: mentions ${impersonatedBrand}, but was sent from ${inp.fromDomain} (unofficial domain).`
        : L === "es"
          ? `Suplantación de marca detectada: menciona ${impersonatedBrand}, pero fue enviado desde ${inp.fromDomain} (dominio no oficial).`
          : `Falsificação de marca detectada: menciona ${impersonatedBrand}, mas foi enviado por ${inp.fromDomain} (domínio não oficial).`
    );
  }

  // 4. Suspicious / bulk tracker links & high-risk TLD
  if (inp.links.some((l) => l.status === "suspicious")) {
    risk += 35;
    alerts.push(L === "en" ? "Contains suspicious links (URL shortener or direct IP)." : L === "es" ? "Contiene enlaces sospechosos (acortador o IP directa)." : "Contém links suspeitos (encurtador ou endereço IP direto).");
  }
  const bulkTrackers = inp.links.filter((l) => BULK_TRACKER_RE.test(l.domain)).map((l) => l.domain);
  if (bulkTrackers.length > 0 && (impersonatedBrand || matchedLures.length > 0)) {
    risk += 10;
    alerts.push(
      L === "en"
        ? `External bulk-mailing tracker links (${bulkTrackers[0]}) do not match sender domain.`
        : L === "es"
          ? `Enlaces externos de envío masivo (${bulkTrackers[0]}) no coinciden con el dominio remitente.`
          : `Links externos de disparo em massa (${bulkTrackers[0]}) divergentes do domínio remetente.`
    );
  }
  const tld = inp.fromRoot.split(".").pop() || "";
  if (HIGH_RISK_TLDS.has(tld)) {
    risk += 20;
    alerts.push(L === "en" ? `High-risk sender TLD (.${tld}) frequently abused in phishing.` : L === "es" ? `Extensión de dominio de alto riesgo (.${tld}) frecuente en phishing.` : `Extensão de domínio de alto risco (.${tld}) frequente em golpes.`);
  }

  // 5. Domain age (RDAP)
  if (inp.domainAgeDays !== null && inp.domainAgeDays < 90) {
    risk += inp.domainAgeDays < 30 ? 30 : 18;
    alerts.push(
      L === "en"
        ? `Newly registered sender domain (${inp.domainAgeDays} days) — strong phishing indicator.`
        : L === "es"
          ? `Dominio remitente recién registrado (${inp.domainAgeDays} días) — fuerte indicador de phishing.`
          : `Domínio remetente recém-registrado (${inp.domainAgeDays} dias) — forte indicador de golpe.`
    );
  }

  // 6. DNSBL & Rspamd
  if (inp.dnsblHits.length > 0) {
    risk += 50;
    alerts.unshift(
      L === "en"
        ? `Listed in Spamhaus DBL blocklist: ${inp.dnsblHits.join(", ")}.`
        : L === "es"
          ? `Listado en lista negra Spamhaus DBL: ${inp.dnsblHits.join(", ")}.`
          : `Listado na blacklist internacional Spamhaus DBL: ${inp.dnsblHits.join(", ")}.`
    );
  }
  if (inp.rspamd && inp.rspamd.score >= 6) {
    risk += inp.rspamd.score >= 10 ? 40 : 25;
    alerts.push(
      L === "en"
        ? `Server Rspamd engine flagged this message (score ${inp.rspamd.score}${inp.rspamd.symbols.length ? `: ${inp.rspamd.symbols.join(", ")}` : ""}).`
        : L === "es"
          ? `El motor Rspamd del servidor marcó este mensaje (puntuación ${inp.rspamd.score}${inp.rspamd.symbols.length ? `: ${inp.rspamd.symbols.join(", ")}` : ""}).`
          : `O motor Rspamd do servidor pontuou esta mensagem como suspeita (score ${inp.rspamd.score}${inp.rspamd.symbols.length ? `: ${inp.rspamd.symbols.join(", ")}` : ""}).`
    );
  }

  const riskScore = Math.min(100, Math.max(0, Math.round(risk)));
  const verdict: "safe" | "warning" | "danger" = riskScore >= 60 ? "danger" : riskScore >= 25 ? "warning" : "safe";

  const hint = impersonatedBrand
    ? L === "en"
      ? `SPF/DKIM/DMARC only validate ${inp.fromDomain} — they do not prove affiliation with ${impersonatedBrand}.`
      : L === "es"
        ? `SPF/DKIM/DMARC solo validan ${inp.fromDomain} — no demuestran vínculo con ${impersonatedBrand}.`
        : `SPF/DKIM/DMARC validam apenas ${inp.fromDomain} — não comprovam vínculo com ${impersonatedBrand}.`
    : verdict === "safe"
      ? L === "en"
        ? `Technical signature valid for ${inp.fromDomain || "sender"} and no fraud indicators found.`
        : L === "es"
          ? `Firma técnica válida para ${inp.fromDomain || "remitente"} y sin indicadores de fraude.`
          : `Assinatura técnica válida para ${inp.fromDomain || "remetente"} e nenhum indício de fraude encontrado.`
      : "";

  return { verdict, riskScore, impersonatedBrand, alerts, hint };
}
