import type { DocsBundle } from "./types";

export const DOCS_PT_BR: DocsBundle = {
  title: "Documentação Integrada do MHost",
  subtitle: "Guias práticos para administrar servidores, revendas, clientes, webmail, anti-spam, DNS, migrações e segurança.",
  searchPlaceholder: "Buscar na documentação...",
  emptyResult: (q) => `Nenhum tópico encontrado para "${q}".`,
  sections: [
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
          title: "Planos, Cotas e Atualizações em 1 Clique",
          points: [
            "Crie planos em GB ou MB em Planos & Cotas ou direto pelo botão + Novo dentro de Clientes e Assinaturas.",
            "Use Acessar conta para navegar como qualquer revenda ou cliente e retorne ao nível anterior em 1 clique.",
            "Mantenha o painel sempre atualizado em Serviços & PHP → Central de Atualizações → Atualizar MHost.",
          ],
        },
      ],
    },
    {
      id: "webmail",
      label: "MHost Mail (/mail)",
      cards: [
        {
          title: "Caixa de Entrada Unificada & Contas Externas",
          points: [
            "Acesse o webmail nativo em /mail com suporte simultâneo a caixas locais do servidor e contas externas IMAP/SMTP (Gmail, Outlook, iCloud e servidores próprios).",
            "Personalize a cor de cada conta e escolha na Caixa Unificada entre exibir a etiqueta (badge) da caixa ou o modo compacto destacado por barra lateral colorida.",
            "Organize sua rotina com remetentes VIP, filtros rápidos, tradução de mensagens, anexos colapsáveis, modo claro/noturno e Imprimir / Salvar em PDF.",
          ],
        },
        {
          title: "Analisador Anti-Phishing & Anti-Scam (Verificar)",
          points: [
            "Clique em Verificar em qualquer e-mail para rodar análise em 6 camadas: score real do Rspamd, SPF/DKIM/DMARC, falsificação de marcas, engenharia social/extorsão, Spamhaus DBL, idade de domínio RDAP e técnicas de evasão.",
            "No próprio card de verificação, use Marcar como Legítimo (treina BAYES_HAM), + Whitelist ou Bloquear domínio + Apagar.",
            "O botão Spam / Scam ensina o Rspamd (BAYES_SPAM), adiciona o remetente/domínio na blacklist global e move ou remove a mensagem.",
          ],
        },
      ],
    },
    {
      id: "mail",
      label: "E-mail & Anti-Spam",
      cards: [
        {
          title: "SSO, Autoconfig Apple & Configuração Manual",
          points: [
            "Acesso em 1 clique (SSO) ao Webmail Roundcube (/webmail/) e ao phpMyAdmin (/phpmyadmin/) sem redigitar senhas.",
            "No modal Configurar de cada caixa postal, baixe o perfil .mobileconfig (macOS/iOS) ou copie IMAP (993 SSL) e SMTP (465 SSL / 587 STARTTLS).",
            "Acompanhe o uso real de disco de cada caixa postal em tempo real e conte com limpeza automática diária de lixeira/spam.",
          ],
        },
        {
          title: "Anti-Spam Global (Rspamd + Redis Bayes + ClamAV)",
          points: [
            "O MHost já sai pronto com pacote público de 5 arquivos .cf (258+ regras) + 98 bloqueios iniciais, Blacklist/Whitelist global e antivírus ClamAV.",
            "Use o Scanner Global de Inboxes (Admin) dentro de Anti-Spam para varrer todas as caixas do servidor ou uma caixa específica com ações em massa (aprender spam, bloquear, apagar ou marcar como legítimo).",
            "Ajuste limites de Spam (add_header), Greylist e Reject diretamente no painel sem reiniciar o serviço de e-mail.",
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
            "Migra planos e cotas, revendas, clientes, arquivos, bancos MariaDB/MySQL, caixas de e-mail e regras Rspamd.",
            "Para chaves SSH, use uma chave dedicada sem passphrase (-N \"\") ou Usuário + Senha SSH.",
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
            "E-mails enviados via SMTP Autenticado (SSL/TLS) e WhatsApp com suporte nativo à Orkesio (UAZAPI), Evolution API e Webhook JSON.",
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
          title: "Autoria & Repositório Oficial",
          points: [
            "Desenvolvido por Ricardo Macari com foco em interface moderna, MHost Mail nativo, anti-spam/anti-phishing avançado, Cloudflare nativo, RBAC em 3 níveis e migração universal.",
            "Baseado no fork open-source HestiaCP (GPL-3.0) para orquestração dos serviços Linux (Nginx, Apache, PHP-FPM, MariaDB, Exim4, Dovecot e Fail2ban).",
          ],
          link: { label: "Repositório oficial MHost no GitHub", href: "https://github.com/rmacari/MHost" },
        },
      ],
    },
  ],
};
