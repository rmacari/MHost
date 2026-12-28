"use client";

import { Database, ExternalLink, KeyRound, Plus } from "lucide-react";
import { useState } from "react";
import type { HostingOverview } from "@/lib/panel/local-hestia";

interface Props {
  data: HostingOverview;
  onAction: (action: string, payload: Record<string, string>) => Promise<void>;
  busy: boolean;
}

function randomPass() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 16; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function DatabasesSection({ data, onAction, busy }: Props) {
  const [dbName, setDbName] = useState("");
  const [dbUser, setDbUser] = useState("");
  const [dbPass, setDbPass] = useState("");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!dbName.trim() || !dbUser.trim() || !dbPass) return;
    await onAction("create-database", {
      owner: data.hostingUser,
      dbName: dbName.trim(),
      dbUser: dbUser.trim(),
      dbPass,
    });
    setDbName("");
    setDbUser("");
    setDbPass("");
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Criar banco de dados MariaDB
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              O prefixo da conta ({data.hostingUser}_) é aplicado automaticamente pelo servidor.
            </p>
          </div>
          <a
            href={`https://${data.system.hostname}/phpmyadmin/`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir phpMyAdmin
          </a>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            value={dbName}
            onChange={(e) => setDbName(e.target.value)}
            placeholder="nome_do_banco"
            required
            className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
          />
          <input
            value={dbUser}
            onChange={(e) => setDbUser(e.target.value)}
            placeholder="usuario_banco"
            required
            className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
          />
          <div className="flex gap-1.5">
            <input
              value={dbPass}
              onChange={(e) => setDbPass(e.target.value)}
              placeholder="Senha"
              required
              className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
            />
            <button
              type="button"
              onClick={() => setDbPass(randomPass())}
              title="Gerar senha forte"
              className="rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50"
            >
              <KeyRound className="h-4 w-4" />
            </button>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 text-sm font-medium disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Criar banco
          </button>
        </div>
      </form>

      {data.databases.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-8 text-center">
          <Database className="h-8 w-8 text-slate-300 mx-auto" />
          <p className="mt-3 font-medium text-slate-700">
            Nenhum banco de dados criado ainda
          </p>
          <p className="text-sm text-slate-500 mt-1">
            Crie seu primeiro banco acima ou migre do Plesk.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.databases.map((dbItem) => (
            <div
              key={dbItem.name}
              className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5"
            >
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <Database className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold text-slate-900 text-sm truncate">
                    {dbItem.name}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    Usuário: {dbItem.dbUser}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between text-xs text-slate-500 pt-3 border-t border-slate-100">
                <span>{dbItem.engine}</span>
                <span>Conta: {dbItem.owner}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
