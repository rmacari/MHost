"use client";

import { Bell, CheckCheck, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

interface NotifItem {
  id: string;
  level: string;
  title: string;
  body: string;
  read: number;
  createdAt: string;
}

export function NotificationBell({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotifItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [popup, setPopup] = useState<NotifItem | null>(null);
  const lastTopId = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/panel/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const j = await res.json();
      const list = (j.notifications || []) as NotifItem[];
      setItems(list);
      setUnread(Number(j.unreadCount || 0));

      const top = list[0];
      if (top && lastTopId.current && top.id !== lastTopId.current && top.read === 0) {
        setPopup(top);
        if (j.settings?.browserEnabled && typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          new Notification(`MHost: ${top.title}`, { body: top.body });
        }
      }
      if (top) lastTopId.current = top.id;
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    load();
    const onRefresh = () => { load(); };
    window.addEventListener("mhost:notify-refresh", onRefresh);
    const t = setInterval(load, 15000);
    return () => {
      window.removeEventListener("mhost:notify-refresh", onRefresh);
      clearInterval(t);
    };
  }, [load]);

  useEffect(() => {
    if (!popup) return;
    const t = setTimeout(() => setPopup(null), 10000);
    return () => clearTimeout(t);
  }, [popup]);

  async function postNotif(payload: Record<string, string>) {
    if (payload.action === "delete-one" && payload.id) {
      setItems((prev) => {
        const next = prev.filter((x) => x.id !== payload.id);
        setUnread(next.filter((x) => x.read === 0).length);
        return next;
      });
    } else if (payload.action === "clear-all") {
      setItems([]);
      setUnread(0);
    } else if (payload.action === "mark-all-read") {
      setItems((prev) => prev.map((x) => ({ ...x, read: 1 })));
      setUnread(0);
    }
    const res = await fetch("/api/panel/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) await load();
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex items-center justify-center rounded-xl bg-white border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
        title="Notificações"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="ml-1.5 rounded-full bg-rose-600 text-white px-1.5 py-0.2 text-[10px] font-bold">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-84 rounded-2xl bg-white border border-slate-200 shadow-xl z-50 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">Notificações</span>
            <div className="flex items-center gap-2.5">
              {unread > 0 && (
                <button type="button" onClick={() => postNotif({ action: "mark-all-read" })} className="inline-flex items-center gap-1 text-teal-600 hover:underline">
                  <CheckCheck className="h-3.5 w-3.5" />Lidas
                </button>
              )}
              {items.length > 0 && (
                <button type="button" onClick={() => postNotif({ action: "clear-all" })} className="text-rose-600 hover:underline">
                  Limpar
                </button>
              )}
              <button type="button" onClick={() => { setOpen(false); onOpenSettings(); }} className="text-slate-500 hover:text-slate-800">
                Configurar
              </button>
            </div>
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <p className="py-4 text-center text-slate-400">Nenhuma notificação ainda.</p>
            ) : (
              items.slice(0, 15).map((n) => (
                <div key={n.id} className={`py-2.5 flex items-start justify-between gap-2 ${n.read === 0 ? "font-medium" : "opacity-75"}`}>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className={n.level === "critical" ? "text-rose-600 font-semibold" : n.level === "warning" ? "text-amber-600 font-semibold" : "text-slate-900 font-semibold"}>
                        {n.title}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">{new Date(n.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                    <p className="text-slate-500">{n.body}</p>
                  </div>
                  <button type="button" onClick={() => postNotif({ action: "delete-one", id: n.id })} className="rounded-lg p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0" title="Apagar notificação">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {popup && (
        <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-96 max-w-[92vw] rounded-2xl bg-white border border-teal-500/60 shadow-2xl p-5 text-xs space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="h-8 w-8 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                <Bell className="h-4 w-4" />
              </span>
              <div>
                <div className="text-sm font-semibold text-slate-900">{popup.title}</div>
                <div className="text-[11px] text-teal-600">Notificação MHost · fecha em 10s</div>
              </div>
            </div>
            <button type="button" onClick={() => setPopup(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar"><X className="h-4 w-4" /></button>
          </div>
          <p className="text-slate-600 pl-10 leading-relaxed">{popup.body}</p>
        </div>
      )}
    </div>
  );
}
