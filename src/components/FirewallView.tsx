"use client";

import { Ban, CheckCircle2, Cloud, Plus, Shield, ShieldAlert, ShieldCheck, Trash2, Unlock } from "lucide-react";
import { useState } from "react";
import type { HostingOverview } from "@/lib/panel/types";
import { useDialog } from "./DialogProvider";
import { WebShieldSection } from "./WebShieldSection";

interface Props {
  data: HostingOverview;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  busy: boolean;
}

const PRESETS = [
  { id: "webhosting", title: "Webhosting Padrão", badge: "Recomendado", desc: "SSH, Web (80/443), SMTP, IMAP, POP3 e Ping.", danger: false },
  { id: "web-only", title: "Somente Web & Apps", badge: "Enxuto", desc: "Fecha portas de e-mail e Ping. Ideal para Laravel/Node/Docker.", danger: false },
  { id: "cloudflare-only", title: "Blindagem Cloudflare", badge: "Anti-Bypass", desc: "Aceita 80/443 apenas das faixas oficiais da Cloudflare.", danger: false },
  { id: "under-attack", title: "Modo Sob Ataque", badge: "Emergência", desc: "Fecha portas extras, endurece Fail2ban (24h) e mantém críticas.", danger: true },
];

export function FirewallView({ data, onAction, busy }: Props) {
  const { confirm } = useDialog();
  const [fwAction, setFwAction] = useState("ACCEPT");
  const [protocol, setProtocol] = useState("TCP");
  const [port, setPort] = useState("");
  const [ip, setIp] = useState("0.0.0.0/0");
  const [comment, setComment] = useState("CUSTOM");
  const [banIp, setBanIp] = useState("");
  const [banChain, setBanChain] = useState("SSH");
  const [wlInput, setWlInput] = useState("");
  const [cfUnderAttackSync, setCfUnderAttackSync] = useState(true);
  const [cfBusy, setCfBusy] = useState(false);
  const [cfMsg, setCfMsg] = useState<string | null>(null);

  async function applyCloudflareUnderAttack(enabled: boolean) {
    setCfBusy(true);
    setCfMsg(null);
    try {
      const res = await fetch("/api/panel/cloudflare/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk-under-attack", enabled }),
      });
      const j = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      setCfMsg(j.message || j.error || (res.ok ? "Concluído." : `Erro HTTP ${res.status}.`));
    } catch (err) {
      setCfMsg(err instanceof Error ? err.message : "Erro ao comunicar com a Cloudflare.");
    } finally {
      setCfBusy(false);
    }
  }

  const myIp = data.clientIp || "";
  const isMyIpProtected = Boolean(myIp && data.whitelistIps.includes(myIp));

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (!port.trim()) return;
    await onAction("fw-add", { fwAction, protocol, port: port.trim(), ip: ip.trim() || "0.0.0.0/0", comment: comment.trim() || "MHOST" });
    setPort("");
  }

  async function handleBan(e: React.FormEvent) {
    e.preventDefault();
    if (!banIp.trim()) return;
    await onAction("f2b-ban", { ip: banIp.trim(), chain: banChain });
    setBanIp("");
  }

  async function handleAddWl(e: React.FormEvent) {
    e.preventDefault();
    if (!wlInput.trim()) return;
    await onAction("fw-whitelist-add", { ip: wlInput.trim() });
    setWlInput("");
  }

  return (
    <div className="space-y-6">
      {/* MHost Web Shield (Proteção HTTP/HTTPS em 3 camadas) */}
      <WebShieldSection />

      {/* Whitelist de Acesso (Anti-Bloqueio) */}
      <div className="rounded-2xl bg-white border border-emerald-500/40 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span className="font-semibold text-sm text-slate-900">Whitelist de Acesso (Anti-Bloqueio)</span>
              {isMyIpProtected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 text-xs font-medium">
                  <CheckCircle2 className="h-3 w-3" />Seu IP está protegido
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Seu IP atual detectado: <strong className="font-mono text-teal-600">{myIp || "não detectado"}</strong> — IPs na whitelist nunca são banidos pelo Fail2ban nem removidos por presets.
            </p>
          </div>
          {myIp && !isMyIpProtected && (
            <button type="button" disabled={busy} onClick={() => onAction("fw-whitelist-add", { ip: myIp })} className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-medium disabled:opacity-50">
              Proteger meu IP agora ({myIp})
            </button>
          )}
        </div>

        <form onSubmit={handleAddWl} className="flex flex-wrap items-end gap-2.5 text-xs">
          <label className="flex-1 min-w-52 block space-y-1">
            <span className="text-slate-500 font-medium">Adicionar outro IP ou CIDR confiável (escritório/casa)</span>
            <input value={wlInput} onChange={(e) => setWlInput(e.target.value)} placeholder="ex: 187.45.120.88" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
          </label>
          <button type="submit" disabled={busy || !wlInput.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-4 py-2 font-medium h-[34px] disabled:opacity-50">
            <Plus className="h-3.5 w-3.5" />Adicionar à Whitelist
          </button>
        </form>

        {data.whitelistIps.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {data.whitelistIps.map((wIp) => (
              <span key={wIp} className="inline-flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs font-mono">
                {wIp}
                <button type="button" disabled={busy} onClick={() => onAction("fw-whitelist-remove", { ip: wIp })} className="text-rose-500 hover:text-rose-700" title="Remover da whitelist">
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 4 Presets com indicação persistente do ativo */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Perfis rápidos de Firewall</h2>
          <span className="rounded-full bg-emerald-50 text-emerald-700 px-3 py-1 text-xs font-semibold">
            Perfil ativo: {PRESETS.find((x) => x.id === data.firewallPreset)?.title || "Personalizado"}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {PRESETS.map((p) => {
            const isActive = data.firewallPreset === p.id;
            return (
              <div key={p.id} className={`rounded-2xl bg-white border shadow-sm p-5 flex flex-col justify-between gap-4 ${isActive ? "border-2 border-emerald-500" : p.danger ? "border-rose-200" : "border-slate-200/80"}`}>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-semibold text-sm ${p.danger ? "text-rose-700" : "text-slate-900"}`}>{p.title}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${isActive ? "bg-emerald-600 text-white" : p.danger ? "bg-rose-50 text-rose-700" : "bg-teal-50 text-teal-700"}`}>
                      {isActive ? "Ativo" : p.badge}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{p.desc}</p>
                  {p.id === "under-attack" && (
                    <label className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 p-2.5 text-[11px] text-slate-700 cursor-pointer mt-2">
                      <input type="checkbox" checked={cfUnderAttackSync} onChange={(e) => setCfUnderAttackSync(e.target.checked)} className="mt-0.5 accent-orange-500" />
                      <span>Ativar também <strong>Under Attack</strong> nas zonas da Cloudflare</span>
                    </label>
                  )}
                </div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={busy || cfBusy}
                    onClick={async () => {
                      const extra = p.id === "under-attack" && cfUnderAttackSync ? " + Under Attack na Cloudflare" : "";
                      if (await confirm({
                        title: `Aplicar perfil "${p.title}"?`,
                        message: `Será aplicado o perfil ${p.title}${extra}. Sua porta SSH e a Whitelist de Admin permanecem protegidas.`,
                        confirmLabel: "Aplicar perfil",
                        tone: p.danger ? "danger" : "dark",
                      })) {
                        await onAction("fw-preset", { preset: p.id });
                        if (p.id === "under-attack" && cfUnderAttackSync) {
                          await applyCloudflareUnderAttack(true);
                        }
                      }
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium disabled:opacity-50 ${isActive ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : p.danger ? "bg-rose-600 hover:bg-rose-700 text-white" : "bg-slate-900 hover:bg-slate-800 text-white"}`}
                  >
                    {isActive ? <CheckCircle2 className="h-3.5 w-3.5" /> : p.danger ? <ShieldAlert className="h-3.5 w-3.5" /> : <Shield className="h-3.5 w-3.5" />}
                    {isActive ? "Perfil em uso (Reaplicar)" : "Aplicar perfil"}
                  </button>
                  {p.id === "under-attack" && (
                    <button
                      type="button"
                      disabled={busy || cfBusy}
                      onClick={() => applyCloudflareUnderAttack(false)}
                      className="w-full inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Cloud className="h-3 w-3 text-orange-500" />Desativar Under Attack na Cloudflare
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {cfMsg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">{cfMsg}</div>}
      </div>

      {/* Regras individuais com labels */}
      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2"><Shield className="h-4 w-4 text-teal-600" />Regras de Firewall (iptables)</h2>
          <p className="text-xs text-slate-500 mt-0.5">Portas críticas (22, 80, 443, 8083) e IPs da Whitelist são protegidos contra remoção acidental.</p>
        </div>

        <form onSubmit={handleAddRule} className="grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs items-end">
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Ação</span><select value={fwAction} onChange={(e) => setFwAction(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"><option value="ACCEPT">ACCEPT</option><option value="DROP">DROP</option></select></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Protocolo</span><select value={protocol} onChange={(e) => setProtocol(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"><option value="TCP">TCP</option><option value="UDP">UDP</option></select></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Porta</span><input value={port} onChange={(e) => setPort(e.target.value)} placeholder="ex: 8080" required className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">IP / Origem</span><input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="0.0.0.0/0" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <label className="block space-y-1"><span className="text-slate-500 font-medium">Comentário</span><input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="CUSTOM" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
          <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3 py-2 font-medium h-[34px] disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Adicionar</button>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.firewallRules.map((rule) => {
            const isProtected = /\b(22|80|443|8083)\b/.test(rule.port) || rule.comment === "MHOST_WHITELIST";
            return (
              <div key={rule.id} className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 font-mono">
                  <div className="font-semibold text-slate-900">{rule.action} {rule.protocol} :{rule.port}</div>
                  <div className="text-slate-500 truncate">{rule.ip} {rule.comment ? `· ${rule.comment}` : ""}</div>
                </div>
                {isProtected ? (
                  <span className="rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-0.5 font-medium shrink-0">Protegida</span>
                ) : (
                  <button type="button" disabled={busy} onClick={() => onAction("fw-delete", { id: rule.id, port: rule.port })} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 shrink-0"><Trash2 className="h-3.5 w-3.5" /></button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Fail2ban */}
      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">IPs Banidos (Fail2ban)</h2>
            <p className="text-xs text-slate-500">{data.fail2banBans.length} IP(s) banidos no momento.</p>
          </div>
          <form onSubmit={handleBan} className="flex flex-wrap items-end gap-2 text-xs">
            <label className="block space-y-1"><span className="text-slate-500 font-medium">IP público</span><input value={banIp} onChange={(e) => setBanIp(e.target.value)} placeholder="185.10.20.30" required className="rounded-xl border border-slate-200 px-3 py-1.5 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Serviço</span><select value={banChain} onChange={(e) => setBanChain(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-1.5 bg-white"><option value="SSH">SSH</option><option value="WEB">WEB</option><option value="MAIL">MAIL</option></select></label>
            <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 font-medium h-[30px] disabled:opacity-50"><Ban className="h-3.5 w-3.5" />Banir IP</button>
          </form>
        </div>
        {data.fail2banBans.length === 0 ? (
          <p className="text-sm text-slate-500 py-2">Nenhum IP banido no momento.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.fail2banBans.map((b) => {
              const isRecidive = b.chain.toUpperCase() === "RECIDIVE";
              return (
                <div key={`${b.ip}-${b.chain}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-col gap-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-slate-900">{b.ip}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAction("f2b-unban", { ip: b.ip, chain: b.chain })}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-500 disabled:opacity-50"
                    >
                      <Unlock className="h-3 w-3" />Desbanir
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                      {b.serviceLabel || b.chain}
                    </span>
                    {isRecidive && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                        Reincidente{b.banCount && b.banCount > 1 ? ` · ${b.banCount}×` : ""}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 leading-relaxed">
                    {b.reason && <div>{b.reason}</div>}
                    <div className="font-mono text-slate-400 mt-0.5">Banido em {b.date} às {b.time}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
