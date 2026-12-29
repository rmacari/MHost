"use client";

import { CheckCircle2, ChevronDown, ChevronRight, ExternalLink, Eye, EyeOff, MailPlus, Plug, RefreshCw, X } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";

export interface ExternalAccountSummary {
  id: string;
  label: string;
  email: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

interface Props {
  owner: string;
  domain: string;
  account: string;
  onConnected: (accounts: ExternalAccountSummary[], newId: string, message: string) => void;
  onClose: () => void;
}

interface DetectedMeta {
  provider: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  tip?: string;
  tipUrl?: string;
  tipLinkLabel?: string;
  detectedBy: "domain" | "mx" | "fallback";
}

export function ExternalMailAccountModal({ owner, domain, account, onConnected, onClose }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [imapHost, setImapHost] = useState("");
  const [imapPort, setImapPort] = useState(993);
  const [imapSecure, setImapSecure] = useState(true);
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState(465);
  const [smtpSecure, setSmtpSecure] = useState(true);

  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<DetectedMeta | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const clean = email.trim().toLowerCase();
    const parts = clean.split("@");
    if (parts.length !== 2 || !parts[0] || !parts[1].includes(".") || parts[1].endsWith(".")) {
      setDetected(null);
      return;
    }

    const timer = setTimeout(async () => {
      setDetecting(true);
      try {
        const res = await fetch("/api/mail/accounts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ owner, domain, account, action: "detect", email: clean }),
        });
        const j = await res.json();
        if (j.ok && j.detected) {
          const d = j.detected as DetectedMeta;
          setDetected(d);
          setImapHost(d.imapHost);
          setImapPort(d.imapPort);
          setImapSecure(d.imapSecure);
          setSmtpHost(d.smtpHost);
          setSmtpPort(d.smtpPort);
          setSmtpSecure(d.smtpSecure);
          setShowManual(d.detectedBy === "fallback");
        }
      } catch {
        // ignore network hiccup during typing
      } finally {
        setDetecting(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [email, owner, domain, account]);

  async function runAction(action: "test" | "add") {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/mail/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          domain,
          account,
          action,
          email: email.trim().toLowerCase(),
          label: detected?.provider || email.trim().split("@")[1] || "Externa",
          username: username.trim() || email.trim().toLowerCase(),
          password,
          imapHost,
          imapPort,
          imapSecure,
          smtpHost,
          smtpPort,
          smtpSecure,
        }),
      });
      const j = await res.json();
      if (j.ok) {
        if (action === "add") {
          onConnected(j.accounts || [], j.id || "", j.message || "Conta conectada!");
          onClose();
        } else {
          setStatus({ ok: true, text: j.message || "Conexão validada!" });
        }
      } else {
        setStatus({ ok: false, text: j.error || "Falha ao conectar." });
      }
    } catch {
      setStatus({ ok: false, text: "Erro de comunicação com o servidor." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <form
        autoComplete="off"
        onSubmit={(e) => { e.preventDefault(); void runAction("add"); }}
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
              <MailPlus className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Adicionar conta de e-mail</h3>
              <p className="text-[11px] text-slate-500">
                Digite seu e-mail e senha — o provedor é detectado automaticamente.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">E-mail *</span>
            <input
              type="text"
              inputMode="email"
              name="mhost_ext_addr"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              data-bwignore="true"
              data-1p-ignore="true"
              data-lpignore="true"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@gmail.com ou contato@suaempresa.com.br"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs outline-none focus:border-teal-500"
            />
          </label>

          {detecting && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-500 flex items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-600" />
              Detectando provedor e servidores IMAP/SMTP...
            </div>
          )}

          {!detecting && detected && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] flex items-center gap-2 ${
                detected.detectedBy === "fallback"
                  ? "bg-amber-50 border-amber-200 text-amber-900"
                  : "bg-emerald-50 border-emerald-200 text-emerald-800"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                {detected.detectedBy === "fallback" ? (
                  <>Domínio personalizado: sugerido <strong className="font-mono">{detected.imapHost}</strong> — verifique abaixo.</>
                ) : (
                  <>
                    Provedor detectado ({detected.detectedBy === "mx" ? "MX DNS" : "automático"}):{" "}
                    <strong>{detected.provider}</strong>{" "}
                    <span className="font-mono opacity-80">({detected.imapHost}:{detected.imapPort})</span>
                  </>
                )}
              </span>
            </div>
          )}

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">Senha (ou Senha de App) *</span>
            <div className="relative">
              <input
                type="text"
                name="mhost_ext_key"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-bwignore="true"
                data-1p-ignore="true"
                data-lpignore="true"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite a senha ou Senha de App"
                style={
                  showPassword
                    ? undefined
                    : ({ WebkitTextSecurity: "disc" } as CSSProperties)
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 pr-9 font-mono text-xs outline-none focus:border-teal-500"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword((v) => !v)}
                title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </label>

          {detected?.tip && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-[11px] text-sky-900 space-y-1.5">
              <div>💡 {detected.tip}</div>
              {detected.tipUrl && (
                <a
                  href={detected.tipUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-teal-600 hover:text-teal-700 underline"
                >
                  {detected.tipLinkLabel || "Abrir configurações de segurança"}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-teal-600"
          >
            {showManual ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            {showManual ? "Ocultar configurações avançadas" : "Configurações avançadas do servidor"}
          </button>

          {showManual && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-2 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Servidor IMAP</span>
                  <input
                    required
                    value={imapHost}
                    onChange={(e) => setImapHost(e.target.value)}
                    placeholder="imap.seudominio.com"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-teal-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Porta IMAP</span>
                  <input
                    type="number"
                    required
                    value={imapPort}
                    onChange={(e) => {
                      const p = Number(e.target.value) || 993;
                      setImapPort(p);
                      setImapSecure(p === 993);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-teal-500"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-2 space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Servidor SMTP</span>
                  <input
                    required
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.seudominio.com"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-teal-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Porta SMTP</span>
                  <input
                    type="number"
                    required
                    value={smtpPort}
                    onChange={(e) => {
                      const p = Number(e.target.value) || 465;
                      setSmtpPort(p);
                      setSmtpSecure(p === 465);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-teal-500"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-600">Usuário de login (opcional, padrão: próprio e-mail)</span>
                <input
                  name="ext-imap-username"
                  autoComplete="off"
                  data-bwignore="true"
                  data-1p-ignore="true"
                  data-lpignore="true"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={email || "usuario@dominio.com"}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-teal-500"
                />
              </label>
            </div>
          )}

          {status && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                status.ok
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border-rose-200 text-rose-700"
              }`}
            >
              {status.text}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={busy || !email || !password || !imapHost}
            onClick={() => void runAction("test")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            <Plug className="h-3.5 w-3.5 text-teal-600" />
            Testar conexão
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || !email || !password || !imapHost}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <MailPlus className="h-3.5 w-3.5" />
              {busy ? "Conectando..." : "Conectar conta"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
