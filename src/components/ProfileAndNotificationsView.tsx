"use client";

import { Bell, Globe, Mail, MessageSquare, Monitor, Moon, Palette, Plus, Save, Shield, Sun, Trash2, User } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { normalizeLocale, SUPPORTED_LOCALES, type LocaleCode } from "@/i18n";
import { useI18n } from "@/i18n/context";
import type { PanelRole } from "@/lib/auth";
import type { HostingOverview } from "@/lib/panel/types";
import { applyThemeMode, subscribeSystemTheme, type ThemeMode } from "@/lib/theme";
import { useDialog } from "./DialogProvider";
import { InlineNotice } from "./InlineNotice";

interface SubAdmin {
  username: string;
  email: string;
  whatsapp: string;
  status: string;
  createdAt: string;
}

export function ProfileAndNotificationsView({
  effectiveRole,
  effectiveUser,
  overview,
  onProfileChanged,
}: {
  effectiveRole: PanelRole;
  effectiveUser: string;
  overview: HostingOverview;
  onProfileChanged: () => void;
}) {
  const { confirm } = useDialog();
  const { locale, setLocale, t } = useI18n();
  const [selectedLocale, setSelectedLocale] = useState<LocaleCode>(locale);
  const [webmailClient, setWebmailClient] = useState<"" | "mhost" | "roundcube">("");
  const [effectiveWebmail, setEffectiveWebmail] = useState<"mhost" | "roundcube">("mhost");
  const [themeMode, setThemeMode] = useState<ThemeMode>("auto");
  const [cardStyle, setCardStyle] = useState<"accent" | "clean">("accent");
  const [cardScope, setCardScope] = useState<"all" | "domains">("all");

  useEffect(() => {
    const syncCards = () => {
      setCardStyle(document.documentElement.dataset.cardStyle === "clean" ? "clean" : "accent");
      setCardScope(document.documentElement.dataset.cardScope === "domains" ? "domains" : "all");
    };
    const unsub = subscribeSystemTheme((mode) => {
      setThemeMode(mode);
      syncCards();
    });
    return unsub;
  }, []);

  function applyColorMode(nextMode: ThemeMode) {
    setThemeMode(nextMode);
    applyThemeMode(nextMode);
  }

  function applyCardStyle(nextStyle: "accent" | "clean") {
    setCardStyle(nextStyle);
    document.documentElement.dataset.cardStyle = nextStyle;
    try { localStorage.setItem("mhost-card-style", nextStyle); } catch { /* ignore */ }
    window.dispatchEvent(new Event("mhost-theme-change"));
  }

  function applyCardScope(nextScope: "all" | "domains") {
    setCardScope(nextScope);
    document.documentElement.dataset.cardScope = nextScope;
    try { localStorage.setItem("mhost-card-scope", nextScope); } catch { /* ignore */ }
    window.dispatchEvent(new Event("mhost-theme-change"));
  }
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [subAdmins, setSubAdmins] = useState<SubAdmin[]>([]);
  const [subUser, setSubUser] = useState("");
  const [subPass, setSubPass] = useState("");
  const [subEmail, setSubEmail] = useState("");

  const [browserEnabled, setBrowserEnabled] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("465");
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [smtpFrom, setSmtpFrom] = useState("");
  const [emailTo, setEmailTo] = useState("");
  const [selectedSmtpDomain, setSelectedSmtpDomain] = useState("");
  const [selectedSmtpMailbox, setSelectedSmtpMailbox] = useState("");

  const availableDomains = useMemo(() => {
    const mailCountByDom = new Map<string, number>();
    for (const m of overview.mails) {
      mailCountByDom.set(m.domain, (mailCountByDom.get(m.domain) || 0) + 1);
    }
    const unique = Array.from(
      new Map(
        overview.sites.map((s) => [s.domain, { domain: s.domain, owner: s.owner, mailCount: mailCountByDom.get(s.domain) || 0 }])
      ).values()
    );
    for (const m of overview.mails) {
      if (!unique.some((u) => u.domain === m.domain)) {
        unique.push({ domain: m.domain, owner: m.owner, mailCount: mailCountByDom.get(m.domain) || 1 });
      }
    }
    return unique.sort((a, b) => {
      const aOwn = a.owner === effectiveUser ? 1 : 0;
      const bOwn = b.owner === effectiveUser ? 1 : 0;
      if (aOwn !== bOwn) return bOwn - aOwn;
      const aSys = a.domain === overview.system.hostname ? 1 : 0;
      const bSys = b.domain === overview.system.hostname ? 1 : 0;
      if (aSys !== bSys) return aSys - bSys;
      if (a.mailCount !== b.mailCount) return b.mailCount - a.mailCount;
      return a.domain.localeCompare(b.domain);
    });
  }, [overview.sites, overview.mails, overview.system.hostname, effectiveUser]);

  const domainMailboxes = useMemo(
    () => overview.mails.filter((m) => m.domain === selectedSmtpDomain).map((m) => m.address),
    [overview.mails, selectedSmtpDomain]
  );

  const applyDomainMailbox = useCallback(
    (dom: string, mailbox: string, profileEmail?: string) => {
      setSelectedSmtpDomain(dom);
      setSelectedSmtpMailbox(mailbox);
      if (!dom) return;
      const chosen = mailbox || `contato@${dom}`;
      setSmtpHost(overview.system.hostname);
      setSmtpPort("465");
      setSmtpSecure(true);
      setSmtpUser(chosen);
      setSmtpFrom(chosen);
      setEmailTo((prev) => prev || profileEmail || chosen);
    },
    [overview.system.hostname]
  );

  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
  const [whatsappProvider, setWhatsappProvider] = useState("orkesio");
  const [whatsappUrl, setWhatsappUrl] = useState("");
  const [whatsappToken, setWhatsappToken] = useState("");
  const [hasWaToken, setHasWaToken] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [events, setEvents] = useState({ loginFail: true, security: true, migration: true, updates: true });
  const [browserPerm, setBrowserPerm] = useState<string>("default");

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [pRes, nRes] = await Promise.all([fetch("/api/panel/profile"), fetch("/api/panel/notifications")]);
    if (pRes.ok) {
      const p = await pRes.json();
      setUsername(p.profile?.username || "");
      setEmail(p.profile?.email || "");
      setWhatsapp(p.profile?.whatsapp || "");
      if (p.profile?.locale) {
        const loc = normalizeLocale(p.profile.locale);
        setSelectedLocale(loc);
        setLocale(loc);
      }
      setWebmailClient((p.profile?.webmailClient || "") as "" | "mhost" | "roundcube");
      setEffectiveWebmail(p.profile?.effectiveWebmailClient === "roundcube" ? "roundcube" : "mhost");
      setSubAdmins(p.subAdmins || []);
    }
    if (nRes.ok) {
      const n = await nRes.json();
      const s = n.settings;
      if (s) {
        setBrowserEnabled(Boolean(s.browserEnabled));
        setEmailEnabled(Boolean(s.emailEnabled));
        setSmtpHost(s.smtpHost || "");
        setSmtpPort(String(s.smtpPort || 465));
        setSmtpSecure(Boolean(s.smtpSecure));
        setSmtpUser(s.smtpUser || "");
        setHasSmtpPass(Boolean(s.hasSmtpPass));
        setSmtpFrom(s.smtpFrom || "");
        setEmailTo(s.emailTo || "");
        setWhatsappEnabled(Boolean(s.whatsappEnabled));
        setWhatsappProvider(s.whatsappProvider || "orkesio");
        setWhatsappUrl(s.whatsappUrl || "");
        setHasWaToken(Boolean(s.hasWhatsappToken));
        setWhatsappPhone(s.whatsappPhone || "");
        if (s.events) setEvents(s.events);

        if (s.smtpUser && s.smtpUser.includes("@")) {
          const dom = s.smtpUser.split("@")[1] || "";
          setSelectedSmtpDomain(dom);
          setSelectedSmtpMailbox(s.smtpUser);
        } else if (!s.smtpHost && availableDomains.length > 0) {
          const defDom = availableDomains[0].domain;
          const defBox = overview.mails.find((m) => m.domain === defDom)?.address || "";
          applyDomainMailbox(defDom, defBox, s.emailTo || "");
        }
      }
    }
  }, [availableDomains, overview.mails, applyDomainMailbox, setLocale]);

  useEffect(() => {
    load();
    if (typeof window !== "undefined" && "Notification" in window) {
      setBrowserPerm(Notification.permission);
    }
  }, [load]);

  async function callApi(url: string, payload: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) {
        if (url === "/api/panel/profile") {
          await load();
          onProfileChanged();
        } else if (payload.action === "save-settings") {
          await load();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function enableBrowserPush() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setMsg("Seu navegador não suporta notificações nativas.");
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    await callApi("/api/panel/notifications", { action: "test-browser" });
    window.dispatchEvent(new Event("mhost:notify-refresh"));
    if (perm === "granted") {
      new Notification("MHost", { body: "Notificações no navegador ativadas com sucesso!" });
    } else {
      setMsg("Alerta enviado ao sino do painel. Permissão nativa do navegador: " + perm + ".");
    }
  }

  return (
    <div className="space-y-5">
      <InlineNotice message={msg} onClose={() => setMsg(null)} className="rounded-2xl bg-slate-100 px-4 py-3 text-slate-800" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Perfil & Sub-Admins */}
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2"><User className="h-4 w-4 text-teal-600" />Meu Perfil & Credenciais</h2>
            <p className="text-xs text-slate-500 mt-0.5">Altere seu usuário, e-mail, WhatsApp de contato e senha de acesso.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Usuário de login</span><input name="prof-user" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">E-mail do perfil</span><input name="prof-email" autoComplete="off" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@seudominio.com" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">WhatsApp (com DDI)</span><input name="prof-wa" autoComplete="off" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="5511999999999" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" /></label>
            <label className="block space-y-1"><span className="text-slate-500 font-medium">Senha atual (p/ trocar usuário/senha)</span><input name="prof-cur-pass" autoComplete="current-password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="••••••••" className="w-full rounded-xl border border-slate-200 px-3 py-2" /></label>
            <label className="sm:col-span-2 block space-y-1"><span className="text-slate-500 font-medium">Nova senha (opcional, mín. 8 caracteres)</span><input name="prof-new-pass" autoComplete="new-password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Deixe vazio para manter a senha atual" className="w-full rounded-xl border border-slate-200 px-3 py-2" /></label>
            <label className="sm:col-span-2 block space-y-1">
              <span className="text-slate-500 font-medium inline-flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-teal-600" />
                {t("profile.languageLabel")}
              </span>
              <select
                value={selectedLocale}
                onChange={async (e) => {
                  const next = normalizeLocale(e.target.value);
                  setSelectedLocale(next);
                  setLocale(next);
                  await callApi("/api/panel/profile", { action: "update-locale", locale: next });
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
              >
                {SUPPORTED_LOCALES.map((loc) => (
                  <option key={loc.code} value={loc.code}>
                    {loc.label} ({loc.shortLabel})
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-slate-400">{t("profile.languageHint")}</span>
            </label>
            <label className="sm:col-span-2 block space-y-1">
              <span className="text-slate-500 font-medium inline-flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-teal-600" />
                {effectiveRole === "admin"
                  ? "Webmail padrão do servidor"
                  : effectiveRole === "reseller"
                    ? "Webmail padrão da revenda"
                    : "Webmail preferido"}
              </span>
              <select
                value={webmailClient}
                onChange={async (e) => {
                  const next = e.target.value as "" | "mhost" | "roundcube";
                  setWebmailClient(next);
                  await callApi("/api/panel/profile", { action: "update-webmail", webmailClient: next });
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
              >
                {effectiveRole !== "admin" && (
                  <option value="">
                    Seguir padrão {effectiveRole === "reseller" ? "do servidor" : "da revenda/servidor"} (atual: {effectiveWebmail === "mhost" ? "MHost Mail" : "Roundcube"})
                  </option>
                )}
                <option value="mhost">MHost Mail — Nativo + Anti-Spam Rspamd (Padrão)</option>
                <option value="roundcube">Roundcube — Clássico Corporativo</option>
              </select>
              <span className="text-[11px] text-slate-400">
                {effectiveRole === "reseller"
                  ? "Usado ao abrir o Webmail em 1 clique e herdado por padrão pelos clientes da sua revenda."
                  : "Define qual cliente abre automaticamente ao clicar em Webmail (SSO em 1 clique)."}
              </span>
            </label>
          </div>
          <button type="button" disabled={busy} onClick={() => { callApi("/api/panel/profile", { action: "update-self", newUsername: username, email, whatsapp, locale: selectedLocale, currentPassword, newPassword }); setCurrentPassword(""); setNewPassword(""); }} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-medium disabled:opacity-50">
            <Save className="h-3.5 w-3.5" />{t("common.save")}
          </button>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"><Palette className="h-4 w-4 text-teal-600" />Aparência &amp; Tema</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Escolha o modo de cor e o estilo de contorno dos cards (aplicado instantaneamente).</p>
            </div>
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-500">Modo de cor (Painel + MHost Mail)</span>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => applyColorMode("auto")}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2.5 py-2 font-semibold transition-colors ${
                    themeMode === "auto" ? "border-teal-500 bg-teal-50 text-teal-700" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5 text-teal-600" />
                  <span>Automático</span>
                  <span className="text-[10px] font-normal text-slate-500">Padrão</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyColorMode("light")}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2.5 py-2 font-semibold transition-colors ${
                    themeMode === "light" ? "border-teal-500 bg-teal-50 text-teal-700" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span>Diurno</span>
                  <span className="text-[10px] font-normal text-slate-500">Claro</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyColorMode("dark")}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2.5 py-2 font-semibold transition-colors ${
                    themeMode === "dark" ? "border-teal-500 bg-teal-50 text-teal-700" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Moon className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Noturno</span>
                  <span className="text-[10px] font-normal text-slate-500">Escuro</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-400">Em Automático, alterna sozinho conforme o tema claro/escuro do seu sistema operacional.</p>
            </div>
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-500">Estilo dos cards</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => applyCardStyle("accent")}
                  className={`text-left rounded-xl border p-3 space-y-2 transition-colors ${
                    cardStyle === "accent"
                      ? "border-teal-500 bg-teal-50"
                      : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                  }`}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="relative overflow-hidden rounded-md border border-slate-300 bg-white p-1.5 space-y-1">
                      <span className="absolute inset-x-0 top-0 h-0.5 bg-teal-500" />
                      <div className="h-1 w-8 rounded-full bg-slate-400" />
                      <div className="h-1 w-full rounded-full bg-teal-500" />
                    </div>
                    <div className="relative overflow-hidden rounded-md border border-rose-300 bg-white p-1.5 space-y-1">
                      <span className="absolute inset-x-0 top-0 h-0.5 bg-rose-500" />
                      <div className="h-1 w-8 rounded-full bg-slate-400" />
                      <div className="h-1 w-full rounded-full bg-rose-500" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-slate-900">Contorno + Status</span>
                    <span className="rounded-full border border-teal-300 bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">Padrão</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">Borda nítida com filete superior colorido por saúde do domínio.</p>
                </button>
                <button
                  type="button"
                  onClick={() => applyCardStyle("clean")}
                  className={`text-left rounded-xl border p-3 space-y-2 transition-colors ${
                    cardStyle === "clean"
                      ? "border-teal-500 bg-teal-50"
                      : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                  }`}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="rounded-md border border-slate-300 bg-white p-1.5 space-y-1">
                      <div className="h-1 w-8 rounded-full bg-slate-400" />
                      <div className="h-1 w-full rounded-full bg-teal-500" />
                    </div>
                    <div className="rounded-md border border-slate-300 bg-white p-1.5 space-y-1">
                      <div className="h-1 w-8 rounded-full bg-slate-400" />
                      <div className="h-1 w-full rounded-full bg-teal-500" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-slate-900">Contorno Minimalista</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">Borda nítida com elevação sutil e destaque teal ao passar o mouse.</p>
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-500">Onde aplicar o estilo</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => applyCardScope("all")}
                  className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${
                    cardScope === "all"
                      ? "border-teal-500 bg-teal-50"
                      : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-slate-900">Todos os cards do painel</span>
                    <span className="rounded-full border border-teal-300 bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700">Padrão</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">Visão Geral, Domínios, Clientes, Serviços, E-mails, Firewall, Anti-Spam e Perfil.</p>
                </button>
                <button
                  type="button"
                  onClick={() => applyCardScope("domains")}
                  className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${
                    cardScope === "domains"
                      ? "border-teal-500 bg-teal-50"
                      : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                  }`}
                >
                  <span className="font-semibold text-slate-900 block">Somente cards de Domínios</span>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">Aplica o filete/destaque apenas na grade de Domínios.</p>
                </button>
              </div>
            </div>
          </div>

          {effectiveRole === "admin" && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"><Shield className="h-4 w-4 text-teal-600" />Sub-Admins do Servidor</h3>
                <span className="text-[11px] text-slate-500">{subAdmins.length} admin(s)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <input name="sub-user" autoComplete="off" value={subUser} onChange={(e) => setSubUser(e.target.value)} placeholder="usuário" className="rounded-xl border border-slate-200 px-3 py-1.5 font-mono" />
                <input name="sub-email" autoComplete="off" value={subEmail} onChange={(e) => setSubEmail(e.target.value)} placeholder="e-mail (opcional)" className="rounded-xl border border-slate-200 px-3 py-1.5 font-mono" />
                <input name="sub-pass" autoComplete="new-password" type="password" value={subPass} onChange={(e) => setSubPass(e.target.value)} placeholder="senha (8+ chars)" className="rounded-xl border border-slate-200 px-3 py-1.5" />
              </div>
              <button type="button" disabled={busy || !subUser.trim() || subPass.length < 8} onClick={() => { callApi("/api/panel/profile", { action: "create-subadmin", username: subUser, email: subEmail, password: subPass }); setSubUser(""); setSubEmail(""); setSubPass(""); }} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3.5 py-1.5 text-xs font-medium disabled:opacity-50">
                <Plus className="h-3.5 w-3.5" />Criar Sub-Admin
              </button>
              <div className="divide-y divide-slate-100 text-xs">
                {subAdmins.map((a) => (
                  <div key={a.username} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-800">{a.username} <span className="text-slate-400 font-sans">({a.status})</span></span>
                    {a.username !== username && (
                      <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Remover Sub-Admin ${a.username}?`, message: "Esta conta perderá imediatamente o acesso administrativo ao MHost.", confirmLabel: "Remover Sub-Admin", tone: "danger" })) callApi("/api/panel/profile", { action: "delete-subadmin", username: a.username }); }} className="text-rose-500 hover:text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Canais de Notificação */}
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4 text-xs">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2"><Bell className="h-4 w-4 text-teal-600" />Canais de Notificação</h2>
            <p className="text-xs text-slate-500 mt-0.5">Navegador, E-mail via SMTP Autenticado (TLS) e WhatsApp.</p>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 font-medium text-slate-800"><input type="checkbox" checked={browserEnabled} onChange={(e) => setBrowserEnabled(e.target.checked)} className="accent-teal-600" />Notificações no navegador + Sino</label>
              <button type="button" onClick={enableBrowserPush} className="rounded-xl bg-teal-600 text-white px-3 py-1.5 font-medium shrink-0">Ativar / Testar</button>
            </div>
            <p className="text-[11px] text-slate-500">
              Permissão do navegador: <strong>{browserPerm === "granted" ? "Concedida" : browserPerm === "denied" ? "Bloqueada" : "Pendente"}</strong> (se o macOS estiver em Foco/Não Perturbe, o alerta aparece no sino e no banner do painel).
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 text-indigo-600" />E-mail (SMTP Autenticado — SSL/TLS)</span>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={emailEnabled} onChange={(e) => setEmailEnabled(e.target.checked)} className="accent-teal-600" />Ativo</label>
            </div>
            {availableDomains.length > 0 && (
              <div className="rounded-xl bg-white border border-teal-200/80 p-2.5 space-y-2">
                <div className="text-[11px] font-medium text-teal-700">Preenchimento automático com conta do servidor</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={selectedSmtpDomain}
                    onChange={(e) => {
                      const dom = e.target.value;
                      const firstBox = overview.mails.find((m) => m.domain === dom)?.address || "";
                      applyDomainMailbox(dom, firstBox, email);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs"
                  >
                    <option value="">Selecionar domínio...</option>
                    {availableDomains.map((d) => (
                      <option key={d.domain} value={d.domain}>
                        {d.domain}{d.mailCount > 0 ? ` (${d.mailCount} caixa${d.mailCount > 1 ? "s" : ""})` : ""}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedSmtpMailbox}
                    disabled={!selectedSmtpDomain || domainMailboxes.length === 0}
                    onChange={(e) => applyDomainMailbox(selectedSmtpDomain, e.target.value, email)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                  >
                    {domainMailboxes.length === 0 ? (
                      <option value="">Nenhuma caixa neste domínio</option>
                    ) : (
                      domainMailboxes.map((addr) => <option key={addr} value={addr}>{addr}</option>)
                    )}
                  </select>
                </div>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="Host SMTP" className="col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
              <input value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} placeholder="465" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input name="smtp-u" autoComplete="off" value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} placeholder="Usuário SMTP" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
              <input
                name="smtp-p"
                autoComplete="new-password"
                type="password"
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                placeholder={
                  smtpHost === overview.system.hostname && !hasSmtpPass
                    ? "Automática (conta local do servidor)"
                    : hasSmtpPass
                      ? "Senha salva (digite p/ trocar)"
                      : "Senha SMTP"
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input value={smtpFrom} onChange={(e) => setSmtpFrom(e.target.value)} placeholder="Remetente (From)" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
              <input value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="Destino (padrão: perfil)" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-slate-600"><input type="checkbox" checked={smtpSecure} onChange={(e) => setSmtpSecure(e.target.checked)} className="accent-teal-600" />SSL/TLS direto (porta 465)</label>
              <button type="button" disabled={busy} onClick={() => callApi("/api/panel/notifications", { action: "test-email" })} className="rounded-xl border border-slate-200 bg-white px-3 py-1 font-medium hover:bg-slate-100">Enviar e-mail teste</button>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5 text-emerald-600" />WhatsApp</span>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={whatsappEnabled} onChange={(e) => setWhatsappEnabled(e.target.checked)} className="accent-emerald-600" />Ativo</label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select value={whatsappProvider} onChange={(e) => setWhatsappProvider(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5">
                <option value="orkesio">Orkesio (UAZAPI)</option>
                <option value="evolution">Evolution API</option>
                <option value="webhook">Webhook JSON</option>
              </select>
              <input value={whatsappUrl} onChange={(e) => setWhatsappUrl(e.target.value)} placeholder={whatsappProvider === "orkesio" ? "https://sua-instancia.uazapi.com/send/text" : "https://api.../message/sendText/inst"} className="col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input name="wa-tok" autoComplete="new-password" type="password" value={whatsappToken} onChange={(e) => setWhatsappToken(e.target.value)} placeholder={hasWaToken ? "Token salvo (digite p/ trocar)" : whatsappProvider === "orkesio" ? "Token da instância Orkesio" : "API Key / Bearer Token"} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
              <input value={whatsappPhone} onChange={(e) => setWhatsappPhone(e.target.value)} placeholder="Destino (padrão: perfil)" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-mono" />
            </div>
            <div className="flex justify-end">
              <button type="button" disabled={busy} onClick={() => callApi("/api/panel/notifications", { action: "test-whatsapp" })} className="rounded-xl bg-emerald-600 text-white px-3 py-1 font-medium">Enviar WhatsApp teste</button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-slate-700 pt-1">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={events.loginFail} onChange={(e) => setEvents({ ...events, loginFail: e.target.checked })} className="accent-teal-600" />Falhas de login</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={events.security} onChange={(e) => setEvents({ ...events, security: e.target.checked })} className="accent-teal-600" />Segurança / Sob Ataque</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={events.migration} onChange={(e) => setEvents({ ...events, migration: e.target.checked })} className="accent-teal-600" />Migrações</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={events.updates} onChange={(e) => setEvents({ ...events, updates: e.target.checked })} className="accent-teal-600" />Atualizações</label>
          </div>

          <button type="button" disabled={busy} onClick={() => { callApi("/api/panel/notifications", { action: "save-settings", browserEnabled, emailEnabled, smtpHost, smtpPort: Number(smtpPort), smtpSecure, smtpUser, smtpPass, smtpFrom, emailTo, whatsappEnabled, whatsappProvider, whatsappUrl, whatsappToken, whatsappPhone, events }); setSmtpPass(""); setWhatsappToken(""); }} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2 font-medium disabled:opacity-50">
            <Save className="h-3.5 w-3.5" />Salvar canais de notificação
          </button>
        </div>
      </div>
    </div>
  );
}
