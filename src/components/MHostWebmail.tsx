"use client";

import {
  Archive,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  Inbox,
  PenSquare,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Star,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { MailComposeModal } from "./MailComposeModal";
import { MailReaderPane, type FullMailMessage } from "./MailReaderPane";
import { MailSettingsModal, type MailboxPrefs } from "./MailSettingsModal";
import { MHostLogoMark } from "./MHostLogo";
import { ThemeToggle } from "./ThemeToggle";

interface MailFolder {
  path: string;
  name: string;
  specialUse: string;
  messages: number;
  unseen: number;
}

interface MailSummary {
  uid: number;
  fromName: string;
  fromAddress: string;
  subject: string;
  date: string;
  seen: boolean;
  flagged: boolean;
}

function folderLabel(f: MailFolder) {
  const s = f.specialUse;
  if (s === "\\Inbox" || f.path.toUpperCase() === "INBOX") return "Caixa de Entrada";
  if (s === "\\Sent" || /^(INBOX\.)?sent$/i.test(f.path)) return "Enviados";
  if (s === "\\Drafts" || /^(INBOX\.)?drafts$/i.test(f.path)) return "Rascunhos";
  if (s === "\\Junk" || /^(INBOX\.)?(spam|junk)$/i.test(f.path)) return "Spam";
  if (s === "\\Trash" || /^(INBOX\.)?trash$/i.test(f.path)) return "Lixeira";
  if (s === "\\Archive" || /^(INBOX\.)?archive$/i.test(f.path)) return "Arquivo";
  return f.name;
}

function folderIcon(f: MailFolder) {
  const s = f.specialUse;
  if (s === "\\Inbox" || f.path.toUpperCase() === "INBOX") return <Inbox className="h-4 w-4" />;
  if (s === "\\Sent" || /^(INBOX\.)?sent$/i.test(f.path)) return <Send className="h-4 w-4" />;
  if (s === "\\Drafts" || /^(INBOX\.)?drafts$/i.test(f.path)) return <FileText className="h-4 w-4" />;
  if (s === "\\Junk" || /^(INBOX\.)?(spam|junk)$/i.test(f.path)) return <ShieldAlert className="h-4 w-4" />;
  if (s === "\\Trash" || /^(INBOX\.)?trash$/i.test(f.path)) return <Trash2 className="h-4 w-4" />;
  if (s === "\\Archive" || /^(INBOX\.)?archive$/i.test(f.path)) return <Archive className="h-4 w-4" />;
  return <Folder className="h-4 w-4" />;
}

function fmtShortDate(iso: string) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

export function MHostWebmail() {
  const params = useSearchParams();
  const owner = params.get("owner") || "";
  const domain = params.get("domain") || "";
  const account = params.get("account") || "";

  const [email, setEmail] = useState(account && domain ? `${account}@${domain}` : "");
  const [canGlobalBlock, setCanGlobalBlock] = useState(false);
  const [folders, setFolders] = useState<MailFolder[]>([]);
  const [quota, setQuota] = useState<{ quota: string; diskUsedMb: number }>({ quota: "unlimited", diskUsedMb: 0 });
  const [activeFolder, setActiveFolder] = useState("INBOX");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalMsgs, setTotalMsgs] = useState(0);
  const [query, setQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [selectedUid, setSelectedUid] = useState<number | null>(null);
  const [activeMessage, setActiveMessage] = useState<FullMailMessage | null>(null);

  const [loadingList, setLoadingList] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<MailboxPrefs>({
    displayName: "",
    signature: "",
    blockExternalImages: true,
    autoMarkRead: true,
    readReceiptPolicy: "never",
    trashRetentionDays: 30,
    spamRetentionDays: 30,
    trustedImageSenders: [],
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragUid, setDragUid] = useState<number | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [composeState, setComposeState] = useState<{
    open: boolean;
    to?: string;
    subject?: string;
    body?: string;
    inReplyTo?: string;
  }>({ open: false });

  const baseQs = `owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}`;

  const loadFolders = useCallback(async () => {
    if (!owner || !domain || !account) return;
    const res = await fetch(`/api/mail/folders?${baseQs}`, { cache: "no-store" });
    const j = await res.json();
    if (res.ok) {
      setEmail(j.email || `${account}@${domain}`);
      setCanGlobalBlock(Boolean(j.canGlobalBlock));
      setFolders(j.folders || []);
      if (j.quota) setQuota(j.quota);
    } else {
      setNotice(j.error || "Erro ao conectar na caixa de e-mail.");
    }
  }, [owner, domain, account, baseQs]);

  const loadMessages = useCallback(async (fld = activeFolder, pg = page, q = query): Promise<MailSummary[]> => {
    if (!owner || !domain || !account) return [];
    setLoadingList(true);
    try {
      const res = await fetch(
        `/api/mail/messages?${baseQs}&folder=${encodeURIComponent(fld)}&page=${pg}&q=${encodeURIComponent(q)}`,
        { cache: "no-store" }
      );
      const j = await res.json();
      if (res.ok) {
        const list: MailSummary[] = j.messages || [];
        setMessages(list);
        setTotalMsgs(j.total || 0);
        setTotalPages(j.totalPages || 1);
        return list;
      } else {
        setNotice(j.error || "Erro ao carregar e-mails.");
        return [];
      }
    } finally {
      setLoadingList(false);
    }
  }, [owner, domain, account, baseQs, activeFolder, page, query]);

  useEffect(() => { loadFolders(); }, [loadFolders]);
  useEffect(() => { loadMessages(activeFolder, page, query); }, [loadMessages, activeFolder, page, query]);
  useEffect(() => {
    if (!owner || !domain || !account) return;
    fetch(`/api/mail/settings?${baseQs}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.settings) setPrefs(j.settings); })
      .catch(() => {});
  }, [owner, domain, account, baseQs]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  async function savePrefs(next: MailboxPrefs) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/mail/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, account, ...next }),
      });
      const j = await res.json();
      setNotice(j.message || j.error || "Salvo.");
      if (j.ok) {
        setPrefs(j.settings || next);
        setSettingsOpen(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function trustImageSender(sender: string) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/mail/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, account, action: "trust-sender", sender }),
      });
      const j = await res.json();
      setNotice(j.message || j.error || "Remetente salvo.");
      if (j.ok && j.settings) {
        setPrefs(j.settings);
      }
    } finally {
      setBusy(false);
    }
  }

  const handleSendReadReceipt = useCallback(
    async (msg: FullMailMessage) => {
      if (!msg.readReceiptTo) return;
      const res = await fetch("/api/mail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          domain,
          account,
          to: msg.readReceiptTo,
          subject: `Lido: ${msg.subject}`,
          text: `Confirmação de leitura enviada por ${email} em ${new Date().toLocaleString("pt-BR")}.`,
          inReplyTo: msg.messageId || undefined,
        }),
      });
      const j = await res.json().catch(() => ({ ok: false }));
      setNotice(j.ok ? `Confirmação de leitura enviada para ${msg.readReceiptTo}.` : (j.error || "Erro ao enviar recibo."));
    },
    [owner, domain, account, email]
  );

  async function runFolderCleanup(trashRetentionDays: number, spamRetentionDays: number) {
    setBusy(true);
    try {
      const res = await fetch("/api/mail/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          domain,
          account,
          action: "run-cleanup",
          trashRetentionDays,
          spamRetentionDays,
        }),
      });
      const j = await res.json();
      setNotice(j.message || j.error || "Limpeza executada.");
      if (j.ok) {
        await Promise.all([loadFolders(), loadMessages(activeFolder, page, query)]);
      }
    } finally {
      setBusy(false);
    }
  }

  async function openMessage(uid: number) {
    setSelectedUid(uid);
    setLoadingMsg(true);
    if (prefs.autoMarkRead) {
      setMessages((prev) => prev.map((m) => (m.uid === uid ? { ...m, seen: true } : m)));
    }
    try {
      const res = await fetch(
        `/api/mail/message?${baseQs}&folder=${encodeURIComponent(activeFolder)}&uid=${uid}&autoRead=${prefs.autoMarkRead ? "1" : "0"}`,
        { cache: "no-store" }
      );
      const j = await res.json();
      if (res.ok) setActiveMessage(j);
      else setNotice(j.error || "Erro ao abrir mensagem.");
    } finally {
      setLoadingMsg(false);
    }
  }

  async function runMailAction(uid: number, action: string, extra?: { blockTarget?: string; targetFolder?: string }) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/mail/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, account, folder: activeFolder, uid, action, ...extra }),
      });
      const j = await res.json();
      setNotice(j.message || j.error || "Concluído.");
      if (j.ok) {
        const removedCurrent =
          ["delete", "archive", "mark-spam", "mark-ham", "move"].includes(action) && selectedUid === uid;
        if (removedCurrent) {
          const idx = messages.findIndex((m) => m.uid === uid);
          const remaining = messages.filter((m) => m.uid !== uid);
          setMessages(remaining);
          const nextUid = idx >= 0 ? (remaining[idx]?.uid ?? remaining[idx - 1]?.uid ?? null) : null;
          if (nextUid) {
            await openMessage(nextUid);
            await Promise.all([loadMessages(activeFolder, page, query), loadFolders()]);
          } else {
            const [fresh] = await Promise.all([loadMessages(activeFolder, page, query), loadFolders()]);
            if (fresh[0]?.uid) {
              await openMessage(fresh[0].uid);
            } else {
              setSelectedUid(null);
              setActiveMessage(null);
            }
          }
        } else {
          await Promise.all([loadMessages(activeFolder, page, query), loadFolders()]);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(action: string, extra?: { blockTarget?: string }) {
    if (!selectedUid) return;
    await runMailAction(selectedUid, action, extra);
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!selectedUid || composeState.open || settingsOpen || busy) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      void runMailAction(selectedUid, "delete");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  async function handleDropOnFolder(targetFolder: MailFolder, droppedUid: number) {
    setDragOverFolder(null);
    setDragUid(null);
    if (!droppedUid || targetFolder.path === activeFolder) return;
    const isTargetSpam = targetFolder.specialUse === "\\Junk" || /^(INBOX\.)?(spam|junk)$/i.test(targetFolder.path);
    const isTargetInbox = targetFolder.specialUse === "\\Inbox" || targetFolder.path.toUpperCase() === "INBOX";
    if (isTargetSpam) {
      await runMailAction(droppedUid, "mark-spam");
    } else if (isSpamFolder && isTargetInbox) {
      await runMailAction(droppedUid, "mark-ham");
    } else {
      await runMailAction(droppedUid, "move", { targetFolder: targetFolder.path });
    }
  }

  const sigBlock = prefs.signature.trim() ? `\n\n--\n${prefs.signature.trim()}` : "";

  async function handleSend(payload: { to: string; cc: string; subject: string; text: string; inReplyTo?: string }) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/mail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, account, ...payload }),
      });
      const j = await res.json();
      setNotice(j.message || j.error || "Enviado.");
      if (j.ok) {
        setComposeState({ open: false });
        await loadFolders();
      }
    } finally {
      setBusy(false);
    }
  }

  const currentFolderObj = folders.find((f) => f.path === activeFolder);
  const isSpamFolder = Boolean(
    currentFolderObj?.specialUse === "\\Junk" || /^(INBOX\.)?(spam|junk)$/i.test(activeFolder)
  );

  if (!owner || !domain || !account) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-6 text-center space-y-3">
        <MHostLogoMark size={44} />
        <h1 className="text-lg font-bold text-slate-900">MHost Mail</h1>
        <p className="text-xs text-slate-500 max-w-sm">
          Abra o Webmail através do botão <strong>Webmail</strong> em qualquer caixa de e-mail do painel MHost.
        </p>
        <Link href="/" className="rounded-xl bg-teal-600 text-white px-4 py-2 text-xs font-semibold">
          ← Voltar ao Painel MHost
        </Link>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#F4F6F9]">
      {/* Topbar */}
      <header className="h-14 bg-white border-b border-slate-200/80 px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <MHostLogoMark size={28} />
            <span className="font-extrabold text-slate-900 text-base tracking-tight">
              M<span className="text-teal-600">Host</span> <span className="font-semibold text-slate-500 text-sm">Mail</span>
            </span>
          </div>
          <span className="hidden sm:inline-block rounded-full bg-slate-100 border border-slate-200 px-3 py-1 text-xs font-mono text-slate-700 truncate">
            {email}
          </span>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(searchInput.trim()); }}
          className="flex-1 max-w-md flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs"
        >
          <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar e-mails, remetentes ou assuntos..."
            className="w-full bg-transparent outline-none text-slate-800"
          />
          {query && (
            <button type="button" onClick={() => { setSearchInput(""); setQuery(""); setPage(1); }} className="text-slate-400 hover:text-slate-700 text-[11px]">
              Limpar
            </button>
          )}
        </form>

        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <Settings className="h-3.5 w-3.5 text-teal-600" />
            <span className="hidden md:inline">Configurações</span>
          </button>
          <button
            type="button"
            onClick={() => { loadFolders(); loadMessages(activeFolder, page, query); }}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
            <span className="hidden md:inline">Atualizar</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100 px-3 py-1.5 text-xs font-semibold text-teal-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Painel</span>
          </Link>
        </div>
      </header>

      {/* 3-Column Shell */}
      <div className="flex-1 min-h-0 overflow-hidden grid grid-cols-1 lg:grid-cols-[220px_340px_minmax(0,1fr)]">
        {/* Col 1: Pastas */}
        <aside className="hidden lg:flex flex-col bg-white border-r border-slate-200/80 p-3 gap-3 overflow-y-auto">
          <button
            type="button"
            onClick={() => setComposeState({ open: true, body: sigBlock })}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2.5 text-xs font-bold shadow-xs"
          >
            <PenSquare className="h-4 w-4" />Escrever e-mail
          </button>

          <nav className="space-y-1 flex-1">
            {folders.map((f) => {
              const active = f.path === activeFolder;
              const isDropTarget = dragOverFolder === f.path && f.path !== activeFolder;
              return (
                <button
                  key={f.path}
                  type="button"
                  onDragOver={(e) => { e.preventDefault(); if (f.path !== activeFolder) setDragOverFolder(f.path); }}
                  onDragLeave={() => { if (dragOverFolder === f.path) setDragOverFolder(null); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const uidStr = e.dataTransfer.getData("text/plain");
                    const uidNum = Number(uidStr) || dragUid || 0;
                    if (uidNum) handleDropOnFolder(f, uidNum);
                  }}
                  onClick={() => { setActiveFolder(f.path); setPage(1); setSelectedUid(null); setActiveMessage(null); }}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium transition ${
                    isDropTarget
                      ? "bg-teal-100 border-2 border-dashed border-teal-500 text-teal-800 font-bold"
                      : active
                        ? "bg-teal-50 text-teal-700 font-bold"
                        : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">{folderIcon(f)}<span className="truncate">{folderLabel(f)}</span></span>
                  {f.messages > 0 && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${active ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-600"}`}>
                      {f.unseen > 0 ? f.unseen : f.messages}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-[11px] text-slate-500">
            <div className="flex justify-between">
              <span>Espaço usado</span>
              <strong className="text-slate-800">{quota.diskUsedMb} MB</strong>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              Cota: {quota.quota === "unlimited" ? "Ilimitada" : `${quota.quota} MB`}
            </div>
          </div>
        </aside>

        {/* Col 2: Lista de E-mails */}
        <section className="flex flex-col min-h-0 bg-white border-r border-slate-200/80">
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-900 truncate">
              {currentFolderObj ? folderLabel(currentFolderObj) : activeFolder} ({totalMsgs})
            </span>
            <div className="flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
              <span>{page}/{totalPages}</span>
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-lg border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40">
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="rounded-lg border border-slate-200 p-1 hover:bg-slate-50 disabled:opacity-40">
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loadingList && messages.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Carregando e-mails...</p>
            ) : messages.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Nenhuma mensagem nesta pasta.</p>
            ) : (
              messages.map((m) => {
                const selected = m.uid === selectedUid;
                return (
                  <button
                    key={m.uid}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      setDragUid(m.uid);
                      e.dataTransfer.setData("text/plain", String(m.uid));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => { setDragUid(null); setDragOverFolder(null); }}
                    onClick={() => openMessage(m.uid)}
                    className={`w-full text-left px-3.5 py-3 space-y-1 transition cursor-grab active:cursor-grabbing ${
                      dragUid === m.uid
                        ? "opacity-50"
                        : selected
                          ? "bg-teal-50/80 border-l-3 border-teal-600"
                          : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs truncate flex items-center gap-1.5 ${!m.seen ? "font-extrabold text-slate-950" : "font-medium text-slate-700"}`}>
                        {!m.seen && <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0" />}
                        <span className="truncate">{m.fromName}</span>
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0 flex items-center gap-1">
                        {m.flagged && <Star className="h-3 w-3 text-amber-400 fill-amber-400" />}
                        {fmtShortDate(m.date)}
                      </span>
                    </div>
                    <div className={`text-xs truncate ${!m.seen ? "font-bold text-slate-900" : "text-slate-600"}`}>
                      {m.subject}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Col 3: Leitor */}
        <MailReaderPane
          owner={owner}
          domain={domain}
          account={account}
          folder={activeFolder}
          isSpamFolder={isSpamFolder}
          canGlobalBlock={canGlobalBlock}
          blockExternalImages={prefs.blockExternalImages}
          readReceiptPolicy={prefs.readReceiptPolicy}
          trustedImageSenders={prefs.trustedImageSenders}
          message={activeMessage}
          loading={loadingMsg}
          busy={busy}
          onAction={handleAction}
          onTrustSender={trustImageSender}
          onSendReadReceipt={handleSendReadReceipt}
          onReply={(m) =>
            setComposeState({
              open: true,
              to: m.fromAddress,
              subject: m.subject.startsWith("Re:") ? m.subject : `Re: ${m.subject}`,
              body: `${sigBlock}\n\n--- Em ${m.date ? new Date(m.date).toLocaleString("pt-BR") : ""}, ${m.fromName} escreveu: ---\n${m.text.slice(0, 1200)}`,
              inReplyTo: m.messageId || undefined,
            })
          }
          onForward={(m) =>
            setComposeState({
              open: true,
              to: "",
              subject: m.subject.startsWith("Fwd:") ? m.subject : `Fwd: ${m.subject}`,
              body: `${sigBlock}\n\n--- Mensagem encaminhada de ${m.fromName} <${m.fromAddress}> ---\n${m.text.slice(0, 1500)}`,
            })
          }
        />
      </div>

      {composeState.open && (
        <MailComposeModal
          fromEmail={email}
          initialTo={composeState.to}
          initialSubject={composeState.subject}
          initialBody={composeState.body}
          inReplyTo={composeState.inReplyTo}
          busy={busy}
          onSend={handleSend}
          onClose={() => setComposeState({ open: false })}
        />
      )}

      {settingsOpen && (
        <MailSettingsModal
          email={email}
          initial={prefs}
          busy={busy}
          onSave={savePrefs}
          onRunCleanup={runFolderCleanup}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {notice && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 max-w-md rounded-xl border border-teal-500/40 bg-slate-900 text-white shadow-2xl px-4 py-2.5 text-xs font-medium flex items-center gap-3"
        >
          <span className="h-2 w-2 rounded-full bg-teal-400 shrink-0" />
          <span className="leading-snug">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            title="Fechar aviso"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
