"use client";

import {
  Archive,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileText,
  Folder,
  Inbox,
  Lock,
  LogOut,
  Mail,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  PenSquare,
  Plus,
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
import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalMailAccountModal, type ExternalAccountSummary } from "./ExternalMailAccountModal";
import { MailComposeModal } from "./MailComposeModal";
import { MailReaderPane, type FullMailMessage } from "./MailReaderPane";
import { ACCOUNT_COLOR_PALETTE, MailSettingsModal, type MailboxPrefs } from "./MailSettingsModal";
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
  accountExtId?: string;
  accountEmail?: string;
  accountLabel?: string;
  accountColorIndex?: number;
}

const UNIFIED_ID = "__unified__";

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
  const paramsOwner = params.get("owner") || "";
  const paramsDomain = params.get("domain") || "";
  const paramsAccount = params.get("account") || "";
  const isStandalone = !(paramsOwner && paramsDomain && paramsAccount);

  const [mailSession, setMailSession] = useState<{ owner: string; domain: string; account: string; email: string } | null>(null);
  const [authChecked, setAuthChecked] = useState(!isStandalone);
  const [hostDomain, setHostDomain] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginRemember, setLoginRemember] = useState(true);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const owner = paramsOwner || mailSession?.owner || "";
  const domain = paramsDomain || mailSession?.domain || "";
  const account = paramsAccount || mailSession?.account || "";

  const [email, setEmail] = useState(account && domain ? `${account}@${domain}` : "");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const h = window.location.hostname.replace(/^(webmail|mail|www)\./i, "");
      if (h && h.includes(".")) setHostDomain(h);
    }
  }, []);

  useEffect(() => {
    if (account && domain) setEmail(`${account}@${domain}`);
  }, [account, domain]);

  useEffect(() => {
    if (!isStandalone) {
      setAuthChecked(true);
      return;
    }
    let cancelled = false;
    fetch("/api/mail/auth", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled) return;
        if (j?.authenticated && j.owner && j.domain && j.account) {
          setMailSession({ owner: j.owner, domain: j.domain, account: j.account, email: j.email });
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setAuthChecked(true); });
    return () => { cancelled = true; };
  }, [isStandalone]);

  async function handleStandaloneLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPassword) return;
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await fetch("/api/mail/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword, remember: loginRemember }),
      });
      const j = await res.json();
      if (res.ok && j?.ok) {
        setMailSession({ owner: j.owner, domain: j.domain, account: j.account, email: j.email });
        setLoginPassword("");
      } else {
        setLoginError(j?.error || "E-mail ou senha incorretos.");
      }
    } catch {
      setLoginError("Falha de conexão com o servidor de e-mail.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleStandaloneLogout() {
    await fetch("/api/mail/auth", { method: "DELETE" }).catch(() => {});
    setMailSession(null);
    setFolders([]);
    setMessages([]);
    setActiveMessage(null);
    setSelectedUid(null);
  }
  const [externalAccounts, setExternalAccounts] = useState<ExternalAccountSummary[]>([]);
  const [activeExtId, setActiveExtId] = useState("");
  const [connectOpen, setConnectOpen] = useState(false);
  const [canGlobalBlock, setCanGlobalBlock] = useState(false);
  const [folders, setFolders] = useState<MailFolder[]>([]);
  const [quota, setQuota] = useState<{ quota: string; diskUsedMb: number }>({ quota: "unlimited", diskUsedMb: 0 });
  const [activeFolder, setActiveFolder] = useState("INBOX");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalMsgs, setTotalMsgs] = useState(0);
  const [query, setQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchScope, setSearchScope] = useState<"headers" | "all">("headers");
  const [quickFilter, setQuickFilter] = useState<"all" | "unread" | "flagged" | "recent7d">("all");
  const listAbortRef = useRef<AbortController | null>(null);
  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [selectedUid, setSelectedUid] = useState<number | null>(null);
  const [selectedExtId, setSelectedExtId] = useState<string>("");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const lastAnchorIndexRef = useRef<number | null>(null);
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
    autoCheckMinutes: 5,
    unifiedInbox: false,
    unifiedDisplayStyle: "badge",
    accountColors: {},
    trustedImageSenders: [],
    filterRules: [],
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"general" | "trusted" | "rules" | "accounts">("general");
  const [prefillRule, setPrefillRule] = useState("");
  const [dragUid, setDragUid] = useState<number | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [foldersWidth, setFoldersWidth] = useState(220);
  const [listWidth, setListWidth] = useState(340);
  const [hideFolders, setHideFolders] = useState(false);
  const [hideList, setHideList] = useState(false);
  const [resizing, setResizing] = useState<"folders" | "list" | null>(null);
  const [layoutReady, setLayoutReady] = useState(false);
  const [composeState, setComposeState] = useState<{
    open: boolean;
    to?: string;
    subject?: string;
    body?: string;
    inReplyTo?: string;
    extId?: string;
  }>({ open: false });

  const isUnified = activeExtId === UNIFIED_ID;
  const effectiveExtId = isUnified ? selectedExtId : activeExtId;
  const primaryEmail = account && domain ? `${account}@${domain}` : "";
  const baseQs = `owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&account=${encodeURIComponent(account)}`;
  const activeQs = activeExtId ? `${baseQs}&extId=${encodeURIComponent(activeExtId)}` : baseQs;

  function getAccountColorStyle(accEmail: string, fallbackIndex = 0) {
    const chosenId = prefs.accountColors?.[accEmail.trim().toLowerCase()];
    if (chosenId) {
      const found = ACCOUNT_COLOR_PALETTE.find((c) => c.id === chosenId);
      if (found) return found;
    }
    return ACCOUNT_COLOR_PALETTE[fallbackIndex % ACCOUNT_COLOR_PALETTE.length];
  }

  const loadExternalAccounts = useCallback(async () => {
    if (!owner || !domain || !account) return;
    try {
      const res = await fetch(`/api/mail/accounts?${baseQs}`, { cache: "no-store" });
      const j = await res.json();
      if (res.ok && Array.isArray(j.accounts)) setExternalAccounts(j.accounts);
    } catch {
      // ignore
    }
  }, [owner, domain, account, baseQs]);

  const loadFolders = useCallback(async () => {
    if (!owner || !domain || !account) return;
    const qs = activeExtId === UNIFIED_ID ? baseQs : activeQs;
    const res = await fetch(`/api/mail/folders?${qs}`, { cache: "no-store" });
    const j = await res.json();
    if (res.ok) {
      setEmail(activeExtId === UNIFIED_ID ? "Todas as Caixas" : (j.email || primaryEmail));
      setCanGlobalBlock(Boolean(j.canGlobalBlock));
      setFolders(j.folders || []);
      if (j.quota) setQuota(j.quota);
    } else {
      setNotice(j.error || "Erro ao conectar na caixa de e-mail.");
    }
  }, [owner, domain, account, activeExtId, baseQs, activeQs, primaryEmail]);

  const loadMessages = useCallback(
    async (fld = activeFolder, pg = page, q = query, scope = searchScope, flt = quickFilter): Promise<MailSummary[]> => {
      if (!owner || !domain || !account) return [];
      listAbortRef.current?.abort();
      const ac = new AbortController();
      listAbortRef.current = ac;
      setLoadingList(true);
      try {
        const res = await fetch(
          `/api/mail/messages?${activeQs}&folder=${encodeURIComponent(fld)}&page=${pg}&q=${encodeURIComponent(q)}&scope=${scope}&filter=${flt}`,
          { cache: "no-store", signal: ac.signal }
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
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return [];
        setNotice("Erro ao carregar e-mails.");
        return [];
      } finally {
        if (listAbortRef.current === ac) setLoadingList(false);
      }
    },
    [owner, domain, account, activeQs, activeFolder, page, query, searchScope, quickFilter]
  );

  useEffect(() => { loadExternalAccounts(); }, [loadExternalAccounts]);
  useEffect(() => { loadFolders(); }, [loadFolders]);
  useEffect(() => { loadMessages(activeFolder, page, query, searchScope, quickFilter); }, [loadMessages, activeFolder, page, query, searchScope, quickFilter]);
  useEffect(() => {
    if (!owner || !domain || !account) return;
    fetch(`/api/mail/settings?${baseQs}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.settings) setPrefs(j.settings); })
      .catch(() => {});
  }, [owner, domain, account, baseQs]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("mhost_mail_layout_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { fw?: number; lw?: number; hf?: boolean; hl?: boolean };
        if (typeof parsed.fw === "number") setFoldersWidth(Math.min(340, Math.max(170, parsed.fw)));
        if (typeof parsed.lw === "number") setListWidth(Math.min(560, Math.max(260, parsed.lw)));
        if (typeof parsed.hf === "boolean") setHideFolders(parsed.hf);
        if (typeof parsed.hl === "boolean") setHideList(parsed.hl);
      }
    } catch {
      // ignore storage errors
    } finally {
      setLayoutReady(true);
    }
  }, []);

  useEffect(() => {
    if (!layoutReady) return;
    try {
      localStorage.setItem(
        "mhost_mail_layout_v1",
        JSON.stringify({ fw: foldersWidth, lw: listWidth, hf: hideFolders, hl: hideList })
      );
    } catch {
      // ignore storage errors
    }
  }, [layoutReady, foldersWidth, listWidth, hideFolders, hideList]);

  function startResize(which: "folders" | "list", e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = which === "folders" ? foldersWidth : listWidth;
    setResizing(which);
    document.body.style.cursor = "col-resize";

    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      if (which === "folders") {
        setFoldersWidth(Math.min(340, Math.max(170, startW + delta)));
      } else {
        setListWidth(Math.min(560, Math.max(260, startW + delta)));
      }
    };
    const onUp = () => {
      setResizing(null);
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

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
        const saved = j.settings || next;
        setPrefs(saved);
        if (!saved.unifiedInbox && activeExtId === UNIFIED_ID) {
          switchAccount("");
        }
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

  async function toggleVipSender(senderRaw: string) {
    const sender = senderRaw.trim().toLowerCase();
    if (!sender.includes("@")) return;
    const currentRules = prefs.filterRules || [];
    const exists = currentRules.some(
      (r) => r.enabled && r.field === "from" && r.action === "star" && r.pattern.toLowerCase() === sender
    );
    const nextRules = exists
      ? currentRules.filter(
          (r) => !(r.field === "from" && r.action === "star" && r.pattern.toLowerCase() === sender)
        )
      : [
          {
            id: `vip-${Date.now()}`,
            field: "from" as const,
            pattern: sender,
            action: "star" as const,
            enabled: true,
          },
          ...currentRules,
        ];

    setBusy(true);
    try {
      const res = await fetch("/api/mail/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, account, ...prefs, filterRules: nextRules }),
      });
      const j = await res.json();
      if (j.ok) {
        setPrefs(j.settings || { ...prefs, filterRules: nextRules });
        setNotice(
          exists
            ? `${sender} removido dos remetentes VIP.`
            : `${sender} marcado como VIP (futuros e-mails serão favoritados automaticamente)!`
        );
        if (!exists && selectedUid) {
          const cur = messages.find((m) => m.uid === selectedUid);
          if (cur && !cur.flagged) {
            setMessages((prev) => prev.map((item) => (item.uid === selectedUid ? { ...item, flagged: true } : item)));
            await runMailAction(selectedUid, "star");
          }
        }
      } else {
        setNotice(j.error || "Erro ao atualizar remetente VIP.");
      }
    } finally {
      setBusy(false);
    }
  }

  function switchAccount(extId: string) {
    if (extId === activeExtId) return;
    setActiveExtId(extId);
    setActiveFolder("INBOX");
    setPage(1);
    setQuery("");
    setSearchInput("");
    setQuickFilter("all");
    setSelectedUid(null);
    setActiveMessage(null);
    setMessages([]);
  }

  async function disconnectExternalAccount(extId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/mail/accounts?${baseQs}&extId=${encodeURIComponent(extId)}`, {
        method: "DELETE",
      });
      const j = await res.json();
      setNotice(j.message || j.error || "Conta desconectada.");
      if (j.ok) {
        setExternalAccounts(j.accounts || []);
        if (activeExtId === extId) switchAccount("");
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
          extId: activeExtId || undefined,
          to: msg.readReceiptTo,
          subject: `Lido: ${msg.subject}`,
          text: `Confirmação de leitura enviada por ${email} em ${new Date().toLocaleString("pt-BR")}.`,
          inReplyTo: msg.messageId || undefined,
        }),
      });
      const j = await res.json().catch(() => ({ ok: false }));
      setNotice(j.ok ? `Confirmação de leitura enviada para ${msg.readReceiptTo}.` : (j.error || "Erro ao enviar recibo."));
    },
    [owner, domain, account, activeExtId, email]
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

  const lastAutoCheckRef = useRef<number>(Date.now());

  useEffect(() => {
    const mins = prefs.autoCheckMinutes ?? 5;
    if (!owner || !domain || !account || mins <= 0) return;
    const intervalMs = mins * 60 * 1000;
    lastAutoCheckRef.current = Date.now();

    const triggerCheck = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (query || page > 1 || settingsOpen) return;
      lastAutoCheckRef.current = Date.now();
      loadFolders();
      loadMessages(activeFolder, 1, "");
    };

    const timer = window.setInterval(triggerCheck, intervalMs);
    const onVis = () => {
      if (!document.hidden && Date.now() - lastAutoCheckRef.current >= intervalMs) {
        triggerCheck();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [owner, domain, account, prefs.autoCheckMinutes, activeFolder, page, query, settingsOpen, loadFolders, loadMessages]);

  const runBulkAction = useCallback(
    async (action: "mark-read" | "mark-unread" | "archive" | "mark-spam" | "delete") => {
      if (selectedKeys.size === 0 || busy) return;
      const picked = messages.filter((m) => {
        const mExt = m.accountExtId ?? activeExtId;
        return selectedKeys.has(`${mExt || "local"}:${m.uid}`);
      });
      if (picked.length === 0) {
        setSelectedKeys(new Set());
        return;
      }

      const byExt = new Map<string, number[]>();
      for (const m of picked) {
        const extKey = isUnified ? (m.accountExtId ?? "") : activeExtId;
        const arr = byExt.get(extKey) || [];
        arr.push(m.uid);
        byExt.set(extKey, arr);
      }

      setBusy(true);
      setNotice(null);
      try {
        let lastMsg = "Ação concluída.";
        let allOk = true;
        for (const [extKey, uids] of byExt.entries()) {
          const res = await fetch("/api/mail/action", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              owner,
              domain,
              account,
              extId: extKey || undefined,
              folder: isUnified ? "INBOX" : activeFolder,
              uids,
              action,
            }),
          });
          const j = await res.json();
          if (!j.ok) allOk = false;
          if (j.message || j.error) lastMsg = j.message || j.error;
        }
        setNotice(lastMsg);
        if (allOk) {
          if (action === "mark-read" || action === "mark-unread") {
            const nextSeen = action === "mark-read";
            setMessages((prev) =>
              prev.map((m) => {
                const mExt = m.accountExtId ?? activeExtId;
                return selectedKeys.has(`${mExt || "local"}:${m.uid}`) ? { ...m, seen: nextSeen } : m;
              }),
            );
          } else {
            setMessages((prev) =>
              prev.filter((m) => {
                const mExt = m.accountExtId ?? activeExtId;
                return !selectedKeys.has(`${mExt || "local"}:${m.uid}`);
              }),
            );
            if (selectedUid && selectedKeys.has(`${(isUnified ? selectedExtId : activeExtId) || "local"}:${selectedUid}`)) {
              setSelectedUid(null);
              setActiveMessage(null);
            }
          }
          setSelectedKeys(new Set());
          await Promise.all([loadFolders(), loadMessages(activeFolder, page, query)]);
        }
      } finally {
        setBusy(false);
      }
    },
    [selectedKeys, busy, messages, activeExtId, isUnified, owner, domain, account, activeFolder, selectedUid, selectedExtId, loadFolders, loadMessages, page, query],
  );

  // Clear multi-selection when switching folder, page, account or search query
  useEffect(() => {
    setSelectedKeys(new Set());
    lastAnchorIndexRef.current = null;
  }, [activeFolder, page, activeExtId, query]);

  // Apple Mail / Windows Mail keyboard shortcuts: ⌘A / Ctrl+A, Esc, Delete/Backspace
  useEffect(() => {
    if (!owner || !domain || !account) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || composeState.open || connectOpen) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName?.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        if (messages.length === 0) return;
        e.preventDefault();
        const next = new Set<string>();
        for (const m of messages) {
          const mExt = m.accountExtId ?? activeExtId;
          next.add(`${mExt || "local"}:${m.uid}`);
        }
        setSelectedKeys(next);
      } else if (e.key === "Escape" && selectedKeys.size > 0) {
        e.preventDefault();
        setSelectedKeys(new Set());
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedKeys.size > 0 && !busy) {
        e.preventDefault();
        void runBulkAction("delete");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [owner, domain, account, settingsOpen, composeState.open, connectOpen, messages, activeExtId, selectedKeys.size, busy, runBulkAction]);

  async function openMessage(uid: number, msgExtId?: string) {
    const targetExt = msgExtId !== undefined ? msgExtId : (isUnified ? selectedExtId : activeExtId);
    setSelectedUid(uid);
    setSelectedExtId(targetExt);
    setLoadingMsg(true);
    if (prefs.autoMarkRead) {
      setMessages((prev) =>
        prev.map((m) =>
          m.uid === uid && (m.accountExtId ?? activeExtId) === (isUnified ? targetExt : activeExtId)
            ? { ...m, seen: true }
            : m
        )
      );
    }
    try {
      const msgQs = targetExt ? `${baseQs}&extId=${encodeURIComponent(targetExt)}` : baseQs;
      const folderToRead = isUnified ? "INBOX" : activeFolder;
      const res = await fetch(
        `/api/mail/message?${msgQs}&folder=${encodeURIComponent(folderToRead)}&uid=${uid}&autoRead=${prefs.autoMarkRead ? "1" : "0"}`,
        { cache: "no-store" }
      );
      const j = await res.json();
      if (res.ok) setActiveMessage(j);
      else setNotice(j.error || "Erro ao abrir mensagem.");
    } finally {
      setLoadingMsg(false);
    }
  }

  async function runMailAction(
    uid: number,
    action: string,
    extra?: { blockTarget?: string; allowTarget?: string; targetFolder?: string; purge?: boolean },
    msgExtId?: string
  ) {
    const targetExt = msgExtId !== undefined ? msgExtId : effectiveExtId;
    const targetFolder = isUnified ? "INBOX" : activeFolder;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/mail/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          domain,
          account,
          extId: targetExt || undefined,
          folder: targetFolder,
          uid,
          action,
          ...extra,
        }),
      });
      const j = await res.json();
      setNotice(j.message || j.error || "Concluído.");
      if (j.ok) {
        if (action === "learn-ham") {
          return;
        }
        if (action === "mark-read" || action === "mark-unread") {
          const nextSeen = action === "mark-read";
          setMessages((prev) =>
            prev.map((m) =>
              m.uid === uid && (!isUnified || (m.accountExtId ?? "") === targetExt)
                ? { ...m, seen: nextSeen }
                : m
            )
          );
          return;
        }
        if (action === "star" || action === "unstar") {
          const nextFlag = action === "star";
          setMessages((prev) =>
            prev.map((m) =>
              m.uid === uid && (!isUnified || (m.accountExtId ?? "") === targetExt)
                ? { ...m, flagged: nextFlag }
                : m
            )
          );
          return;
        }

        const isRemoval = ["delete", "archive", "mark-spam", "mark-ham", "move"].includes(action);
        if (isRemoval) {
          const isCurrent = selectedUid === uid && (!isUnified || selectedExtId === targetExt);
          const idx = messages.findIndex(
            (m) => m.uid === uid && (!isUnified || (m.accountExtId ?? "") === targetExt)
          );
          const remaining = messages.filter(
            (m) => !(m.uid === uid && (!isUnified || (m.accountExtId ?? "") === targetExt))
          );
          setMessages(remaining);
          setTotalMsgs((t) => Math.max(0, t - 1));

          if (isCurrent) {
            const nextMsg = idx >= 0 ? (remaining[idx] ?? remaining[idx - 1] ?? null) : null;
            if (nextMsg) {
              await openMessage(nextMsg.uid, isUnified ? (nextMsg.accountExtId ?? "") : activeExtId);
            } else {
              const fresh = await loadMessages(activeFolder, page, query, searchScope, quickFilter);
              if (fresh[0]) {
                await openMessage(fresh[0].uid, isUnified ? (fresh[0].accountExtId ?? "") : activeExtId);
              } else {
                setSelectedUid(null);
                setActiveMessage(null);
              }
            }
          }
          // Refresh folder counters silently in background without blocking UI
          void loadFolders();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(action: string, extra?: { blockTarget?: string; purge?: boolean }) {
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

  async function handleSend(payload: { to: string; cc: string; subject: string; text: string; inReplyTo?: string; extId?: string }) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/mail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          domain,
          account,
          ...payload,
          extId: payload.extId !== undefined ? payload.extId : (activeExtId || undefined),
        }),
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
    if (!authChecked) {
      return (
        <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-6">
          <div className="h-10 w-10 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600 animate-pulse">
            <Mail className="h-5 w-5" />
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden relative">
          <div className="h-1 w-full bg-teal-500" />
          <form onSubmit={handleStandaloneLogin} className="p-7 space-y-5">
            <div className="text-center space-y-1.5">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
                <Mail className="h-6 w-6" />
              </div>
              <h1 className="text-lg font-bold text-slate-900">Webmail</h1>
              <p className="text-xs text-slate-500">Acesse sua caixa de entrada com seu e-mail e senha</p>
              {hostDomain && (
                <span className="inline-block rounded-full border border-teal-200 bg-teal-50 px-3 py-0.5 font-mono text-[11px] font-semibold text-teal-700">
                  {hostDomain}
                </span>
              )}
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Endereço de e-mail</label>
                <input
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder={hostDomain ? `seunome@${hostDomain}` : "seunome@seudominio.com"}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 outline-none focus:border-teal-500"
                  required
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Senha</label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Sua senha de e-mail"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500"
                  required
                />
              </div>
              <div className="flex items-center justify-between pt-0.5">
                <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={loginRemember}
                    onChange={(e) => setLoginRemember(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  Manter conectado por 7 dias
                </label>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <Lock className="h-3 w-3" />IMAP / TLS
                </span>
              </div>
            </div>

            {loginError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full rounded-xl bg-teal-600 hover:bg-teal-700 text-white py-2.5 px-4 text-sm font-semibold transition disabled:opacity-50"
            >
              {loginBusy ? "Autenticando..." : "Entrar no Webmail"}
            </button>
          </form>
        </div>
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
          onSubmit={(e) => { e.preventDefault(); setPage(1); setSearchScope("headers"); setQuery(searchInput.trim()); }}
          className="flex-1 max-w-md flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs"
        >
          {loadingList && query ? (
            <RefreshCw className="h-3.5 w-3.5 text-teal-600 animate-spin shrink-0" />
          ) : (
            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          )}
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar assunto, remetente ou destinatário..."
            className="w-full bg-transparent outline-none text-slate-800"
          />
          {query && (
            <button type="button" onClick={() => { setSearchInput(""); setQuery(""); setSearchScope("headers"); setPage(1); }} className="text-slate-400 hover:text-slate-700 text-[11px] shrink-0">
              Limpar
            </button>
          )}
        </form>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden lg:flex items-center gap-1 mr-1">
            <button
              type="button"
              onClick={() => setHideFolders((v) => !v)}
              title={hideFolders ? "Mostrar coluna de Pastas" : "Ocultar coluna de Pastas"}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                hideFolders
                  ? "border-teal-500/60 bg-teal-50 text-teal-700"
                  : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
              }`}
            >
              {hideFolders ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
              <span className="hidden xl:inline">Pastas</span>
            </button>
            <button
              type="button"
              onClick={() => setHideList((v) => !v)}
              title={hideList ? "Mostrar lista de E-mails" : "Ocultar lista de E-mails"}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                hideList
                  ? "border-teal-500/60 bg-teal-50 text-teal-700"
                  : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Lista</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const focus = !(hideFolders && hideList);
                setHideFolders(focus);
                setHideList(focus);
              }}
              title={hideFolders && hideList ? "Sair do Modo Leitura" : "Modo Leitura (ocultar pastas e lista)"}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                hideFolders && hideList
                  ? "border-teal-500/60 bg-teal-50 text-teal-700"
                  : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
              }`}
            >
              {hideFolders && hideList ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span className="hidden 2xl:inline">Leitura</span>
            </button>
          </div>
          <ThemeToggle />
          <button
            type="button"
            onClick={() => { setSettingsTab("general"); setPrefillRule(""); setSettingsOpen(true); }}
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
          {isStandalone ? (
            <button
              type="button"
              onClick={handleStandaloneLogout}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-semibold text-rose-700"
              title="Sair do Webmail"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          ) : (
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100 px-3 py-1.5 text-xs font-semibold text-teal-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Painel</span>
            </Link>
          )}
        </div>
      </header>

      {/* 3-Column Shell (Resizable & Collapsible) */}
      <div className="flex-1 min-h-0 overflow-hidden flex">
        {/* Col 1: Pastas */}
        {!hideFolders && (
          <>
            <aside
              style={{ width: foldersWidth }}
              className="hidden lg:flex flex-col shrink-0 bg-white p-3 gap-3 overflow-y-auto"
            >
              {/* Seletor de Contas Conectadas */}
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2 space-y-1">
                <div className="flex items-center justify-between px-1.5 pb-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Contas ({1 + externalAccounts.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setConnectOpen(true)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-teal-600 hover:text-teal-700"
                  >
                    <Plus className="h-3 w-3" />Conectar
                  </button>
                </div>

                {prefs.unifiedInbox && externalAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => switchAccount(UNIFIED_ID)}
                    className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-left transition ${
                      isUnified
                        ? "bg-teal-50 border border-teal-200/80 text-teal-800 font-bold"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    <Inbox className="h-3.5 w-3.5 text-teal-500 shrink-0" />
                    <span className="truncate flex-1">Todas as Caixas</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => switchAccount("")}
                  className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-left transition ${
                    activeExtId === ""
                      ? "bg-teal-50 border border-teal-200/80 text-teal-800 font-bold"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full shrink-0 ${getAccountColorStyle(primaryEmail, 0).dot}`} />
                  <span className="font-mono truncate flex-1" title={primaryEmail}>{primaryEmail}</span>
                  <span className="rounded bg-teal-500/15 px-1 text-[9px] font-bold text-teal-700 shrink-0">MHost</span>
                </button>

                {externalAccounts.map((acc, idx) => {
                  const isAct = activeExtId === acc.id;
                  const accDot = getAccountColorStyle(acc.email, idx + 1).dot;
                  return (
                    <div
                      key={acc.id}
                      className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] transition ${
                        isAct
                          ? "bg-teal-50 border border-teal-200/80 text-teal-800 font-bold"
                          : "text-slate-600 hover:bg-white"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => switchAccount(acc.id)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left"
                      >
                        <span className={`h-2 w-2 rounded-full shrink-0 ${accDot}`} />
                        <span className="font-mono truncate" title={`${acc.email} (${acc.label})`}>
                          {acc.email}
                        </span>
                      </button>
                      <button
                        type="button"
                        title="Desconectar conta"
                        onClick={() => void disconnectExternalAccount(acc.id)}
                        className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-slate-400 hover:text-rose-600 shrink-0"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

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
            {quota.quota === "external" ? (
              <div className="flex justify-between">
                <span>Tipo de conta</span>
                <strong className="text-sky-600">IMAP Externo</strong>
              </div>
            ) : (
              <>
                <div className="flex justify-between">
                  <span>Espaço usado</span>
                  <strong className="text-slate-800">{quota.diskUsedMb} MB</strong>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Cota: {quota.quota === "unlimited" ? "Ilimitada" : `${quota.quota} MB`}
                </div>
              </>
            )}
          </div>
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              title="Arraste para redimensionar Pastas (duplo clique restaura)"
              onMouseDown={(e) => startResize("folders", e)}
              onDoubleClick={() => setFoldersWidth(220)}
              className={`hidden lg:block w-1.5 shrink-0 cursor-col-resize transition ${
                resizing === "folders" ? "bg-teal-500" : "bg-slate-200/80 hover:bg-teal-500/80"
              }`}
            />
          </>
        )}

        {/* Col 2: Lista de E-mails */}
        {!hideList && (
          <>
            <section
              style={{ width: listWidth }}
              className="flex flex-col min-h-0 shrink-0 w-full lg:w-auto bg-white"
            >
          <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-900 truncate">
              {isUnified ? "Todas as Caixas" : (currentFolderObj ? folderLabel(currentFolderObj) : activeFolder)} ({totalMsgs})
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

          {/* Quick filter pills */}
          <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "Todos" },
                { id: "unread", label: "Não lidos" },
                { id: "flagged", label: "★ Favoritos" },
                { id: "recent7d", label: "7 dias" },
              ] as const
            ).map((pill) => {
              const active = quickFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => { setQuickFilter(pill.id); setPage(1); }}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition ${
                    active
                      ? "bg-teal-600 border-teal-500 text-white"
                      : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {/* Bulk selection action bar (shown when 1+ messages selected via ⌘A/Ctrl+A, Shift/⌘-Click) */}
          {selectedKeys.size > 0 && (
            <div className="px-3 py-2 border-b border-teal-700 bg-slate-900 text-slate-100 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-teal-300 inline-flex items-center gap-1">
                  <Check className="h-3.5 w-3.5" />
                  {selectedKeys.size} {selectedKeys.size === 1 ? "mensagem selecionada" : "mensagens selecionadas"}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedKeys(new Set())}
                  className="text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-0.5"
                  title="Limpar seleção (Esc)"
                >
                  Limpar <X className="h-3 w-3" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <button type="button" disabled={busy} onClick={() => void runBulkAction("mark-read")} className="rounded-lg border border-teal-700 bg-teal-950 hover:bg-teal-900 px-2 py-1 font-semibold text-teal-100 disabled:opacity-50">
                  Lidas
                </button>
                <button type="button" disabled={busy} onClick={() => void runBulkAction("mark-unread")} className="rounded-lg border border-teal-700 bg-teal-950 hover:bg-teal-900 px-2 py-1 font-semibold text-teal-100 disabled:opacity-50">
                  Não lidas
                </button>
                <button type="button" disabled={busy} onClick={() => void runBulkAction("archive")} className="rounded-lg border border-teal-700 bg-teal-950 hover:bg-teal-900 px-2 py-1 font-semibold text-teal-100 disabled:opacity-50">
                  Arquivar
                </button>
                <button type="button" disabled={busy} onClick={() => void runBulkAction("mark-spam")} className="rounded-lg border border-amber-700 bg-amber-950 hover:bg-amber-900 px-2 py-1 font-semibold text-amber-200 disabled:opacity-50">
                  Spam
                </button>
                <button type="button" disabled={busy} onClick={() => void runBulkAction("delete")} className="rounded-lg border border-rose-700 bg-rose-950 hover:bg-rose-900 px-2 py-1 font-semibold text-rose-200 disabled:opacity-50">
                  Apagar
                </button>
              </div>
            </div>
          )}

          {(loadingList || query) && (
            <div className="px-3.5 py-2 border-b border-slate-100 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              {loadingList ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-teal-700">
                  <RefreshCw className="h-3 w-3 animate-spin shrink-0" />
                  {query
                    ? `Buscando "${query}"${searchScope === "all" ? " (incluindo corpo)" : ""}...`
                    : "Carregando mensagens..."}
                </span>
              ) : (
                <>
                  <span className="text-slate-600 truncate">
                    <strong>{totalMsgs}</strong> resultado(s) para <strong>&ldquo;{query}&rdquo;</strong>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => { setPage(1); setSearchScope((s) => (s === "headers" ? "all" : "headers")); }}
                      className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
                        searchScope === "all"
                          ? "border-teal-500/60 bg-teal-50 text-teal-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {searchScope === "all" ? "Só cabeçalhos" : "+ Incluir corpo"}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setSearchInput(""); setQuery(""); setSearchScope("headers"); setPage(1); }}
                      className="rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                    >
                      Limpar
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className={`flex-1 overflow-y-auto divide-y divide-slate-100 transition-opacity ${loadingList ? "opacity-50 pointer-events-none" : ""}`}>
            {loadingList && messages.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Carregando e-mails...</p>
            ) : messages.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">Nenhuma mensagem nesta pasta.</p>
            ) : (
              messages.map((m, idx) => {
                const mExt = m.accountExtId ?? activeExtId;
                const rowKey = `${mExt || "local"}:${m.uid}`;
                const isMultiSelected = selectedKeys.has(rowKey);
                const selected = isMultiSelected || (m.uid === selectedUid && (!isUnified || mExt === selectedExtId));
                const tagStyle = getAccountColorStyle(m.accountEmail || primaryEmail, m.accountColorIndex ?? 0);
                const colorOnlyMode = isUnified && prefs.unifiedDisplayStyle === "color";
                return (
                  <button
                    key={rowKey}
                    type="button"
                    title={isUnified && m.accountEmail ? `Conta: ${m.accountEmail}` : undefined}
                    draggable={!isUnified}
                    onDragStart={(e) => {
                      if (isUnified) return;
                      setDragUid(m.uid);
                      e.dataTransfer.setData("text/plain", String(m.uid));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => { setDragUid(null); setDragOverFolder(null); }}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey) {
                        e.preventDefault();
                        setSelectedKeys((prev) => {
                          const next = new Set(prev);
                          if (next.has(rowKey)) next.delete(rowKey);
                          else next.add(rowKey);
                          return next;
                        });
                        lastAnchorIndexRef.current = idx;
                        return;
                      }
                      if (e.shiftKey && lastAnchorIndexRef.current !== null) {
                        e.preventDefault();
                        const start = Math.min(lastAnchorIndexRef.current, idx);
                        const end = Math.max(lastAnchorIndexRef.current, idx);
                        setSelectedKeys((prev) => {
                          const next = new Set(prev);
                          for (let i = start; i <= end; i++) {
                            const item = messages[i];
                            if (!item) continue;
                            const itemExt = item.accountExtId ?? activeExtId;
                            next.add(`${itemExt || "local"}:${item.uid}`);
                          }
                          return next;
                        });
                        return;
                      }
                      if (selectedKeys.size > 0) setSelectedKeys(new Set());
                      lastAnchorIndexRef.current = idx;
                      openMessage(m.uid, isUnified ? mExt : activeExtId);
                    }}
                    style={
                      colorOnlyMode
                        ? {
                            backgroundColor: selected ? undefined : tagStyle.tint,
                          }
                        : undefined
                    }
                    className={`relative w-full text-left ${colorOnlyMode ? "pl-4 pr-3.5" : "px-3.5"} py-3 space-y-1 transition ${isUnified ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"} ${
                      dragUid === m.uid
                        ? "opacity-50"
                        : selected
                          ? colorOnlyMode
                            ? "bg-teal-50/80 ring-1 ring-inset ring-teal-500/40"
                            : "bg-teal-50/80 border-l-3 border-teal-600"
                          : "hover:bg-slate-50"
                    }`}
                  >
                    {colorOnlyMode && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 w-1"
                        style={{ backgroundColor: tagStyle.hex }}
                      />
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs truncate flex items-center gap-1.5 ${!m.seen ? "font-extrabold text-slate-950" : "font-medium text-slate-700"}`}>
                        {selectedKeys.size > 0 && (
                          <span
                            className={`h-3.5 w-3.5 rounded flex items-center justify-center shrink-0 border ${
                              isMultiSelected
                                ? "bg-teal-600 border-teal-600 text-white"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {isMultiSelected && <Check className="h-2.5 w-2.5" />}
                          </span>
                        )}
                        {!m.seen && <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0" />}
                        <span className="truncate">{m.fromName}</span>
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0 flex items-center gap-1.5">
                        <span
                          role="button"
                          tabIndex={-1}
                          draggable={false}
                          title={m.flagged ? "Remover dos favoritos" : "Adicionar aos favoritos"}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            const nextFlag = !m.flagged;
                            setMessages((prev) =>
                              prev.map((item) =>
                                item.uid === m.uid && (!isUnified || (item.accountExtId ?? "") === mExt)
                                  ? { ...item, flagged: nextFlag }
                                  : item
                              )
                            );
                            void runMailAction(m.uid, nextFlag ? "star" : "unstar", undefined, isUnified ? mExt : activeExtId);
                          }}
                          className="p-0.5 rounded cursor-pointer hover:bg-amber-500/15"
                        >
                          <Star className={`h-3.5 w-3.5 ${m.flagged ? "text-amber-400 fill-amber-400" : "text-slate-300 hover:text-amber-400"}`} />
                        </span>
                        {fmtShortDate(m.date)}
                      </span>
                    </div>
                    <div className={`text-xs truncate ${!m.seen ? "font-bold text-slate-900" : "text-slate-600"}`}>
                      {m.subject}
                    </div>
                    {isUnified && prefs.unifiedDisplayStyle !== "color" && m.accountEmail && (
                      <div className="pt-0.5">
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-mono font-semibold ${tagStyle.pill}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${tagStyle.dot}`} />
                          {m.accountEmail}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
            </section>
            <div
              role="separator"
              aria-orientation="vertical"
              title="Arraste para redimensionar Lista (duplo clique restaura)"
              onMouseDown={(e) => startResize("list", e)}
              onDoubleClick={() => setListWidth(340)}
              className={`hidden lg:block w-1.5 shrink-0 cursor-col-resize transition ${
                resizing === "list" ? "bg-teal-500" : "bg-slate-200/80 hover:bg-teal-500/80"
              }`}
            />
          </>
        )}

        {/* Col 3: Leitor */}
        <div className={`flex-1 min-w-0 min-h-0 flex flex-col ${resizing ? "pointer-events-none select-none" : ""}`}>
        <MailReaderPane
          owner={owner}
          domain={domain}
          account={account}
          extId={effectiveExtId}
          folder={isUnified ? "INBOX" : activeFolder}
          isSpamFolder={!isUnified && isSpamFolder}
          canGlobalBlock={!effectiveExtId && canGlobalBlock}
          isStarred={Boolean(
            messages.find((m) => m.uid === activeMessage?.uid && (!isUnified || (m.accountExtId ?? "") === selectedExtId))?.flagged
          )}
          isVipSender={Boolean(
            activeMessage?.fromAddress &&
              (prefs.filterRules || []).some(
                (r) =>
                  r.enabled &&
                  r.field === "from" &&
                  r.action === "star" &&
                  r.pattern.toLowerCase() === activeMessage.fromAddress.trim().toLowerCase()
              )
          )}
          blockExternalImages={prefs.blockExternalImages}
          readReceiptPolicy={prefs.readReceiptPolicy}
          trustedImageSenders={prefs.trustedImageSenders}
          message={activeMessage}
          loading={loadingMsg}
          busy={busy}
          onAction={handleAction}
          onToggleStar={async () => {
            if (!selectedUid) return;
            const cur = messages.find((m) => m.uid === selectedUid);
            const nextFlag = !(cur?.flagged ?? false);
            setMessages((prev) => prev.map((item) => (item.uid === selectedUid ? { ...item, flagged: nextFlag } : item)));
            await runMailAction(selectedUid, nextFlag ? "star" : "unstar");
          }}
          onToggleVip={toggleVipSender}
          onTrustSender={trustImageSender}
          onSendReadReceipt={handleSendReadReceipt}
          onCreateRule={(sender) => {
            setPrefillRule(sender);
            setSettingsTab("rules");
            setSettingsOpen(true);
          }}
          onReply={(m) =>
            setComposeState({
              open: true,
              to: m.fromAddress,
              subject: m.subject.startsWith("Re:") ? m.subject : `Re: ${m.subject}`,
              body: `${sigBlock}\n\n--- Em ${m.date ? new Date(m.date).toLocaleString("pt-BR") : ""}, ${m.fromName} escreveu: ---\n${m.text.slice(0, 1200)}`,
              inReplyTo: m.messageId || undefined,
              extId: effectiveExtId,
            })
          }
          onForward={(m) =>
            setComposeState({
              open: true,
              to: "",
              subject: m.subject.startsWith("Fwd:") ? m.subject : `Fwd: ${m.subject}`,
              body: `${sigBlock}\n\n--- Mensagem encaminhada de ${m.fromName} <${m.fromAddress}> ---\n${m.text.slice(0, 1500)}`,
              extId: effectiveExtId,
            })
          }
        />
        </div>
      </div>

      {composeState.open && (
        <MailComposeModal
          fromEmail={email}
          sendAccounts={[
            { id: "", email: primaryEmail, label: "Padrão · MHost" },
            ...externalAccounts.map((a) => ({ id: a.id, email: a.email, label: a.label || "Externa" })),
          ]}
          defaultExtId={composeState.extId !== undefined ? composeState.extId : (isUnified ? "" : activeExtId)}
          initialTo={composeState.to}
          initialSubject={composeState.subject}
          initialBody={composeState.body}
          inReplyTo={composeState.inReplyTo}
          busy={busy}
          onSend={handleSend}
          onClose={() => setComposeState({ open: false })}
        />
      )}

      {connectOpen && (
        <ExternalMailAccountModal
          owner={owner}
          domain={domain}
          account={account}
          onConnected={(accounts, newId, msg) => {
            setExternalAccounts(accounts);
            setNotice(msg);
            if (newId) switchAccount(newId);
          }}
          onClose={() => setConnectOpen(false)}
        />
      )}

      {settingsOpen && (
        <MailSettingsModal
          email={primaryEmail || email}
          initial={prefs}
          folders={folders.map((f) => ({ path: f.path, label: folderLabel(f) }))}
          externalAccounts={externalAccounts}
          initialTab={settingsTab}
          prefillRulePattern={prefillRule}
          busy={busy}
          onSave={savePrefs}
          onRunCleanup={runFolderCleanup}
          onConnectExternal={() => {
            setSettingsOpen(false);
            setConnectOpen(true);
          }}
          onDisconnectExternal={disconnectExternalAccount}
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
