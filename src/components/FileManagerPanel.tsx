"use client";

import { ArrowUp, FileCode, FilePlus, Folder, FolderPlus, PackageOpen, Save, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useDialog } from "./DialogProvider";

interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtime: string;
}

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function FileManagerPanel({ owner, domain }: { owner: string; domain: string }) {
  const { confirm, prompt } = useDialog();
  const [curPath, setCurPath] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async (p = curPath) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/panel/files?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&path=${encodeURIComponent(p)}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) setMsg(j.error || "Erro ao listar arquivos.");
      else {
        setCurPath(j.path || "");
        setEntries(j.entries || []);
      }
    } finally {
      setBusy(false);
    }
  }, [owner, domain, curPath]);

  useEffect(() => { load(""); }, [owner, domain]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openEdit(filePath: string) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/panel/files?owner=${encodeURIComponent(owner)}&domain=${encodeURIComponent(domain)}&mode=read&path=${encodeURIComponent(filePath)}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) setMsg(j.error || "Não foi possível abrir o arquivo.");
      else {
        setEditingPath(filePath);
        setEditContent(j.content ?? "");
      }
    } finally {
      setBusy(false);
    }
  }

  async function callFile(payload: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/panel/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, domain, ...payload }),
      });
      const j = await res.json();
      setMsg(j.message || j.error || "Concluído.");
      if (j.ok) await load(curPath);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.set("owner", owner);
      fd.set("domain", domain);
      fd.set("path", curPath);
      fd.set("file", file);
      const res = await fetch("/api/panel/files", { method: "POST", body: fd });
      const j = await res.json();
      setMsg(j.message || j.error || "Upload concluído.");
      if (j.ok) await load(curPath);
    } finally {
      e.target.value = "";
      setBusy(false);
    }
  }

  const parentPath = curPath.includes("/") ? curPath.slice(0, curPath.lastIndexOf("/")) : "";
  const crumbs = curPath ? curPath.split("/").filter(Boolean) : [];
  const docrootRel = `web/${domain}/public_html`;

  return (
    <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-sm text-slate-900">Gerenciador de Arquivos</h3>
          <div className="flex flex-wrap items-center gap-1 text-xs font-mono text-teal-600 mt-0.5">
            <button type="button" onClick={() => load("")} className="hover:underline font-semibold">/home/{owner}</button>
            {crumbs.map((seg, idx) => {
              const target = crumbs.slice(0, idx + 1).join("/");
              return (
                <span key={target} className="inline-flex items-center gap-1">
                  <span className="text-slate-400">/</span>
                  <button type="button" onClick={() => load(target)} className="hover:underline">{seg}</button>
                </span>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {curPath !== docrootRel && (
            <button type="button" onClick={() => load(docrootRel)} className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50/70 text-teal-700 px-3 py-1.5 font-medium hover:bg-teal-100/70">
              <Folder className="h-3.5 w-3.5" />public_html
            </button>
          )}
          {curPath && (
            <button type="button" onClick={() => load(parentPath)} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-50">
              <ArrowUp className="h-3.5 w-3.5" />Voltar
            </button>
          )}
          <button type="button" disabled={busy} onClick={async () => { const n = await prompt({ title: "Criar nova pasta", placeholder: "ex: assets", confirmLabel: "Criar pasta" }); if (n) callFile({ action: "mkdir", path: curPath, name: n }); }} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-50">
            <FolderPlus className="h-3.5 w-3.5" />Nova Pasta
          </button>
          <button type="button" disabled={busy} onClick={async () => { const n = await prompt({ title: "Criar novo arquivo", placeholder: "ex: .htaccess ou index.php", confirmLabel: "Criar arquivo" }); if (n) callFile({ action: "touch", path: curPath, name: n }); }} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-50">
            <FilePlus className="h-3.5 w-3.5" />Novo Arquivo
          </button>
          <label className="cursor-pointer inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 font-medium">
            <Upload className="h-3.5 w-3.5" />Upload / ZIP
            <input type="file" onChange={handleUpload} className="hidden" />
          </label>
        </div>
      </div>

      {msg && <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 text-xs text-slate-700">{msg}</div>}

      {editingPath && (
        <div className="rounded-xl border border-teal-500/40 bg-slate-50 p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-semibold text-slate-900">Editando: /home/{owner}/{editingPath}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={busy} onClick={() => callFile({ action: "save", path: editingPath, content: editContent })} className="inline-flex items-center gap-1 rounded-lg bg-teal-600 text-white px-3 py-1 font-medium">
                <Save className="h-3.5 w-3.5" />Salvar
              </button>
              <button type="button" onClick={() => setEditingPath(null)} className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500"><X className="h-3.5 w-3.5" /></button>
            </div>
          </div>
          <textarea rows={14} value={editContent} onChange={(e) => setEditContent(e.target.value)} className="w-full rounded-xl bg-slate-900 text-slate-100 p-3 font-mono text-xs outline-none" />
        </div>
      )}

      <div className="rounded-xl border border-slate-200 overflow-x-auto text-xs">
        <table className="w-full text-left">
          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
            <tr><th className="px-3 py-2">Nome</th><th className="px-3 py-2">Tamanho</th><th className="px-3 py-2">Modificado</th><th className="px-3 py-2 text-right">Ações</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            {entries.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-400 font-sans">Pasta vazia.</td></tr>
            ) : (
              entries.map((item) => (
                <tr key={item.path} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => (item.isDir ? load(item.path) : openEdit(item.path))} className="inline-flex items-center gap-2 text-slate-800 hover:text-teal-600 font-medium">
                      {item.isDir ? <Folder className="h-3.5 w-3.5 text-amber-500" /> : <FileCode className="h-3.5 w-3.5 text-slate-400" />}
                      {item.name}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-slate-500">{item.isDir ? "—" : fmtSize(item.size)}</td>
                  <td className="px-3 py-2 text-slate-400">{item.mtime ? new Date(item.mtime).toLocaleString("pt-BR") : "—"}</td>
                  <td className="px-3 py-2 text-right font-sans space-x-2">
                    {!item.isDir && item.name.toLowerCase().endsWith(".zip") && (
                      <button type="button" disabled={busy} onClick={() => callFile({ action: "unzip", path: item.path })} className="inline-flex items-center gap-1 text-teal-600 font-medium hover:underline">
                        <PackageOpen className="h-3.5 w-3.5" />Extrair
                      </button>
                    )}
                    {!item.isDir && (
                      <button type="button" onClick={() => openEdit(item.path)} className="text-teal-600 font-medium hover:underline">Editar</button>
                    )}
                    <button type="button" disabled={busy} onClick={async () => { if (await confirm({ title: `Apagar "${item.name}"?`, message: "Esta ação remove o arquivo ou pasta permanentemente da sua conta.", confirmLabel: "Apagar", tone: "danger" })) callFile({ action: "delete", path: item.path }); }} className="text-rose-500 hover:text-rose-700"><Trash2 className="h-3.5 w-3.5 inline" /></button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
