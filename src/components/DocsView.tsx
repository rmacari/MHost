"use client";

import { BookOpen, ExternalLink, Search } from "lucide-react";
import { useState } from "react";

interface DocSection {
  id: string;
  label: string;
  cards: Array<{
    title: string;
    points: string[];
    link?: { label: string; href: string };
  }>;
}

const SECTIONS: DocSection[] = [
  {
    id: "start",
    label: "Primeiros Passos",
    cards: [
      {
        title: "Hierarquia em 3 Níveis (Root → Revenda → Cliente)",
        points: [
          "Root (Admin): controle total do servidor, firewall, PHP, atualizações de segurança LTS, sub-admins, logs globais e migrações.",
          "Revenda (Sub-root): cria e gerencia seus próprios clientes, planos e domínios com botão único Acessar conta.",
          "Cliente: controla PHP, SSL, e-mails, bancos, DNS, Laravel, Node.js, Docker e logs dos seus próprios sites.",
        ],
      },
      {
        title: "Planos, Cotas e Assinaturas",
        points: [
          "Crie planos em GB ou MB em Planos & Cotas ou direto pelo botão + Novo dentro de Clientes e Assinaturas.",
          "Novas assinaturas usam automaticamente a versão padrão do PHP do servidor (alterável depois no painel do domínio).",
          "Use Acessar conta para navegar como qualquer revenda ou cliente e retorne ao nível anterior em 1 clique.",
        ],
      },
    ],
  },
  {
    id: "dns",
    label: "DNS & Cloudflare",
    cards: [
      {
        title: "Conectar Conta Cloudflare (1 vez para todos os domínios)",
        points: [
          "Em DNS & Zonas, cole um API Token com Zone:Read, DNS:Edit, Zone Settings:Edit e Cache Purge (All zones).",
          "O token é armazenado com criptografia AES-256-GCM e libera gestão de registros, Purge Cache, Modo Dev e Under Attack.",
          "Use o botão Apontar p/ este servidor para configurar A (@ e www) automaticamente com o IP público do VPS.",
        ],
        link: { label: "Abrir Cloudflare API Tokens", href: "https://dash.cloudflare.com/profile/api-tokens" },
      },
      {
        title: "DNS Local (BIND9)",
        points: [
          "Opcional para domínios fora da Cloudflare. Apenas o Root pode instalar BIND9 sob demanda e liberar a porta 53.",
          "Uma vez ativo pelo Root, revendas e clientes podem criar e editar zonas locais de seus domínios.",
        ],
      },
    ],
  },
  {
    id: "mail",
    label: "E-mail & Anti-Spam",
    cards: [
      {
        title: "Webmail, Autoconfig Apple & Configuração Manual",
        points: [
          "Cada caixa de e-mail tem acesso direto ao Webmail (/webmail/) e botão Configurar.",
          "No modal Configurar, baixe o perfil .mobileconfig (macOS/iOS) ou copie IMAP (993 SSL) e SMTP (465 SSL / 587 STARTTLS).",
          "Bancos de dados possuem acesso direto ao phpMyAdmin (/phpmyadmin/).",
        ],
      },
      {
        title: "Anti-Spam Global (Rspamd + ClamAV)",
        points: [
          "Ajuste limites de Spam (add_header), Greylist e Reject diretamente no Rspamd sem reiniciar o e-mail.",
          "Gerencie Blacklist/Whitelist global e mantenha a auto-atualização do antivírus ClamAV ativa.",
        ],
      },
    ],
  },
  {
    id: "apps",
    label: "Laravel, Node & Docker",
    cards: [
      {
        title: "Laravel por Domínio",
        points: [
          "Detecta projetos Laravel automaticamente, configura docroot /public, executa Artisan (migrate, cache, optimize) e edita .env com backup.",
        ],
      },
      {
        title: "Node.js (PM2) & Docker",
        points: [
          "Instalação global de PM2 e Docker Engine é exclusiva do Root.",
          "Com os módulos ativos, cada domínio pode gerenciar processos PM2, containers e consultar logs ao vivo.",
        ],
      },
    ],
  },
  {
    id: "migrate",
    label: "Migração Universal",
    cards: [
      {
        title: "Autodetecção de Servidores",
        points: [
          "Detecta automaticamente Plesk, cPanel/WHM, DirectAdmin, CyberPanel, painéis Linux e servidores Linux puros (Nginx/Apache).",
          "Migra planos e cotas, revendas, clientes, arquivos, bancos MariaDB/MySQL, caixas de e-mail e regras Rspamd (com configtest + rollback).",
          "Para chaves SSH, use uma chave dedicada sem passphrase (-N \"\") ou Usuário + Senha SSH de uso único.",
        ],
      },
      {
        title: "Virada Segura de DNS (Cutover)",
        points: [
          "A alteração de IP na Cloudflare só é liberada no Passo 4 após a migração concluir e após sua confirmação explícita.",
          "Apenas registros A (@ e www) são atualizados — MX, TXT, SPF, DKIM e Proxy são preservados.",
        ],
      },
    ],
  },
  {
    id: "sec",
    label: "Segurança & Notificações",
    cards: [
      {
        title: "Firewall, Whitelist & Modo Sob Ataque",
        points: [
          "Proteja sempre seu IP na Whitelist anti-bloqueio antes de aplicar perfis restritivos.",
          "O Modo Sob Ataque endurece o Fail2ban/iptables e pode ativar simultaneamente o Under Attack em todas as zonas Cloudflare conectadas.",
          "Login protegido por Rate-Limiting (máx. 5 tentativas falhas a cada 15 minutos) e auditoria completa em Logs & Auditoria.",
        ],
      },
      {
        title: "Notificações (Navegador, SMTP Autenticado & Orkesio)",
        points: [
          "Configure seu e-mail e WhatsApp em Perfil & Notificações.",
          "E-mails sempre enviados via SMTP Autenticado (SSL/TLS) e WhatsApp com suporte nativo à Orkesio (UAZAPI), Evolution API e Webhook JSON.",
        ],
      },
    ],
  },
  {
    id: "license",
    label: "Sobre & Licença (GPL-3.0)",
    cards: [
      {
        title: "Licença Open-Source — GNU GPL v3.0",
        points: [
          "O MHost é software livre distribuído sob a licença GNU General Public License v3.0 (GPL-3.0), a mesma licença do motor base HestiaCP.",
          "Você tem total liberdade para usar o MHost comercialmente em serviços de hospedagem, revenda, suporte e consultoria.",
          "Qualquer redistribuição ou modificação pública do código-fonte deve manter a licença GPL-3.0 e os créditos originais.",
        ],
        link: { label: "Ver licença GPL-3.0 completa (GNU)", href: "https://www.gnu.org/licenses/gpl-3.0.html" },
      },
      {
        title: "Autoria & Créditos do Fork",
        points: [
          "Desenvolvido por Ricardo Macari com foco em interface moderna, segurança reforçada, Cloudflare nativo, RBAC em 3 níveis e migração universal.",
          "Baseado no fork open-source HestiaCP (GPL-3.0) para orquestração dos serviços Linux (Nginx, Apache, PHP-FPM, MariaDB, Exim4, Dovecot e Fail2ban).",
        ],
        link: { label: "Repositório base HestiaCP no GitHub", href: "https://github.com/hestiacp/hestiacp" },
      },
    ],
  },
];

export function DocsView() {
  const [tab, setTab] = useState("start");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const visibleCards = q
    ? SECTIONS.flatMap((s) =>
        s.cards
          .filter((c) => `${s.label} ${c.title} ${c.points.join(" ")}`.toLowerCase().includes(q))
          .map((c) => ({ ...c, group: s.label })),
      )
    : (SECTIONS.find((s) => s.id === tab)?.cards ?? []).map((c) => ({ ...c, group: "" }));

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-teal-600" />Documentação Integrada do MHost
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Guias práticos para administrar servidores, revendas, clientes, DNS, e-mails, migrações e segurança.
            </p>
          </div>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar na documentação..."
              className="rounded-xl border border-slate-200 pl-8 pr-3 py-1.5 text-xs w-60"
            />
          </div>
        </div>

        {!q && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setTab(s.id)}
                className={`rounded-xl px-3.5 py-1.5 font-medium ${tab === s.id ? "bg-teal-600 text-white" : "bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleCards.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">Nenhum tópico encontrado para "{query}".</p>
          ) : (
            visibleCards.map((c) => (
              <div key={c.title} className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-sm text-teal-700">{c.title}</h3>
                  {c.group && <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] text-slate-600">{c.group}</span>}
                </div>
                <ul className="list-disc pl-4 space-y-1.5 text-slate-600 leading-relaxed">
                  {c.points.map((pt) => <li key={pt}>{pt}</li>)}
                </ul>
                {c.link && (
                  <a href={c.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-600 font-semibold hover:underline pt-1">
                    {c.link.label} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
