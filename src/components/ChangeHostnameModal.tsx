"use client";

import { CheckCircle2, Cloud, ExternalLink, Globe, Loader2, RefreshCw, ShieldAlert, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/context";

interface Props {
  open: boolean;
  currentHostname: string;
  onClose: () => void;
}

interface CheckResult {
  hostname: string;
  serverIp: string;
  resolvedIps: string[];
  dnsMatches: boolean;
  cloudflareAvailable: boolean;
  cloudflareZone: string | null;
}

const I18N = {
  "pt-BR": {
    title: "Alterar Hostname & URL do Painel",
    subtitle: "Atualiza o hostname do servidor, Nginx, SSL Let's Encrypt, Exim4 e Dovecot mantendo acesso seguro.",
    placeholder: "ex: picard.macari.com.br",
    checkDns: "Verificar DNS",
    dnsOk: "DNS validado!",
    dnsOkDesc: (h: string, ip: string) => `${h} já aponta para o IP deste servidor (${ip}).`,
    dnsFail: "DNS ainda não aponta para este servidor.",
    dnsFailDesc: (h: string, ip: string, cur: string) =>
      `Crie um registro A para ${h} apontando para ${ip} (atual: ${cur || "nenhum"}).`,
    cfBtn: (z: string) => `Criar registro A na Cloudflare (${z})`,
    step1: "1. Atualiza hostname Linux + Exim4 + Dovecot (v-change-sys-hostname)",
    step2: (h: string) => `2. Cria proxy Nginx (mhost-proxy) + SSL Let's Encrypt para ${h}`,
    step3: (old: string) => `3. Mantém ${old} ativo como fallback seguro`,
    ptrTitle: "Lembrete de e-mail (rDNS / PTR):",
    ptrDesc: (ip: string, h: string) =>
      `após a troca, configure o DNS reverso do IP ${ip || "do servidor"} no painel do provedor VPS para ${h}.`,
    cancel: "Cancelar",
    apply: (h: string) => `Aplicar ${h}`,
    applying: "Aplicando e emitindo SSL...",
    openNew: (u: string) => `Abrir ${u}`,
  },
  en: {
    title: "Change Server Hostname & Panel URL",
    subtitle: "Updates server hostname, Nginx proxy, Let's Encrypt SSL, Exim4, and Dovecot safely.",
    placeholder: "e.g. panel.yourdomain.com",
    checkDns: "Check DNS",
    dnsOk: "DNS verified!",
    dnsOkDesc: (h: string, ip: string) => `${h} already points to this server IP (${ip}).`,
    dnsFail: "DNS does not point to this server yet.",
    dnsFailDesc: (h: string, ip: string, cur: string) =>
      `Create an A record for ${h} pointing to ${ip} (current: ${cur || "none"}).`,
    cfBtn: (z: string) => `Create A record on Cloudflare (${z})`,
    step1: "1. Updates Linux hostname + Exim4 + Dovecot (v-change-sys-hostname)",
    step2: (h: string) => `2. Creates Nginx proxy (mhost-proxy) + Let's Encrypt SSL for ${h}`,
    step3: (old: string) => `3. Keeps ${old} active as a safe fallback`,
    ptrTitle: "Email deliverability reminder (rDNS / PTR):",
    ptrDesc: (ip: string, h: string) =>
      `after switching, set the reverse DNS (PTR) of IP ${ip || "your server"} at your VPS provider to ${h}.`,
    cancel: "Cancel",
    apply: (h: string) => `Apply ${h}`,
    applying: "Applying & issuing SSL...",
    openNew: (u: string) => `Open ${u}`,
  },
  es: {
    title: "Cambiar Hostname y URL del Panel",
    subtitle: "Actualiza el hostname del servidor, Nginx, SSL Let's Encrypt, Exim4 y Dovecot de forma segura.",
    placeholder: "ej: panel.tudominio.com",
    checkDns: "Verificar DNS",
    dnsOk: "¡DNS validado!",
    dnsOkDesc: (h: string, ip: string) => `${h} ya apunta a la IP de este servidor (${ip}).`,
    dnsFail: "El DNS aún no apunta a este servidor.",
    dnsFailDesc: (h: string, ip: string, cur: string) =>
      `Crea un registro A para ${h} apuntando a ${ip} (actual: ${cur || "ninguno"}).`,
    cfBtn: (z: string) => `Crear registro A en Cloudflare (${z})`,
    step1: "1. Actualiza hostname Linux + Exim4 + Dovecot (v-change-sys-hostname)",
    step2: (h: string) => `2. Crea proxy Nginx (mhost-proxy) + SSL Let's Encrypt para ${h}`,
    step3: (old: string) => `3. Mantiene ${old} activo como respaldo seguro`,
    ptrTitle: "Recordatorio de correo (rDNS / PTR):",
    ptrDesc: (ip: string, h: string) =>
      `después del cambio, configura el DNS inverso de la IP ${ip || "del servidor"} en tu proveedor VPS hacia ${h}.`,
    cancel: "Cancelar",
    apply: (h: string) => `Aplicar ${h}`,
    applying: "Aplicando y emitiendo SSL...",
    openNew: (u: string) => `Abrir ${u}`,
  },
} as const;

export function ChangeHostnameModal({ open, currentHostname, onClose }: Props) {
  const { locale } = useI18n();
  const L = I18N[locale] ?? I18N["pt-BR"];
  const [hostname, setHostname] = useState("");
  const [checking, setChecking] = useState(false);
  const [busyCf, setBusyCf] = useState(false);
  const [applying, setApplying] = useState(false);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successUrl, setSuccessUrl] = useState<string | null>(null);

  if (!open) return null;

  const clean = hostname.trim().toLowerCase();

  async function runCheck(target = clean) {
    if (!target) return;
    setChecking(true);
    setError(null);
    setSuccessUrl(null);
    try {
      const res = await fetch(`/api/panel/hostname?hostname=${encodeURIComponent(target)}`);
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setCheck(null);
        setError(j.error || "Erro ao verificar DNS.");
      } else {
        setCheck(j as CheckResult);
      }
    } catch {
      setError("Falha ao consultar DNS.");
    } finally {
      setChecking(false);
    }
  }

  async function createCloudflareA() {
    if (!clean) return;
    setBusyCf(true);
    setError(null);
    try {
      const res = await fetch("/api/panel/hostname", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cloudflare-a", hostname: clean }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || "Falha ao criar registro A na Cloudflare.");
      } else {
        setTimeout(() => void runCheck(clean), 2500);
      }
    } catch {
      setError("Falha de rede ao chamar Cloudflare.");
    } finally {
      setBusyCf(false);
    }
  }

  async function handleApply() {
    if (!clean || !check?.dnsMatches) return;
    setApplying(true);
    setError(null);
    try {
      const res = await fetch("/api/panel/hostname", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "apply", hostname: clean }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || j.message || "Falha ao alterar hostname.");
      } else {
        setSuccessUrl(j.newUrl || `https://${clean}`);
      }
    } catch {
      setError("Falha ao aplicar novo hostname.");
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Globe className="h-4 w-4 text-teal-600" />
              {L.title}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{L.subtitle}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2">
          <input
            value={hostname}
            onChange={(e) => {
              setHostname(e.target.value);
              setCheck(null);
              setSuccessUrl(null);
            }}
            placeholder={L.placeholder}
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
          />
          <button
            type="button"
            disabled={checking || !clean}
            onClick={() => void runCheck()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50 shrink-0"
          >
            {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {L.checkDns}
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        {check && check.dnsMatches && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <strong>{L.dnsOk}</strong> {L.dnsOkDesc(check.hostname, check.serverIp)}
            </div>
          </div>
        )}

        {check && !check.dnsMatches && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-2">
            <div className="flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>{L.dnsFail}</strong> {L.dnsFailDesc(check.hostname, check.serverIp, check.resolvedIps.join(", "))}
              </div>
            </div>
            {check.cloudflareAvailable && check.cloudflareZone && (
              <button
                type="button"
                disabled={busyCf}
                onClick={() => void createCloudflareA()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
              >
                {busyCf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                {L.cfBtn(check.cloudflareZone)}
              </button>
            )}
          </div>
        )}

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-[11px] text-slate-600">
          <div>{L.step1}</div>
          <div>{L.step2(clean || "novo.dominio.com")}</div>
          <div>{L.step3(currentHostname)}</div>
        </div>

        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-900">
          <strong>{L.ptrTitle}</strong> {L.ptrDesc(check?.serverIp || "", clean || "novo.dominio.com")}
        </div>

        {successUrl ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-emerald-800">✓ {successUrl}</span>
            <a
              href={successUrl}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 text-xs font-semibold"
            >
              {L.openNew(successUrl)} <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              {L.cancel}
            </button>
            <button
              type="button"
              disabled={applying || !check?.dnsMatches}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {applying ? L.applying : L.apply(clean || "hostname")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
