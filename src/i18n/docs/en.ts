import type { DocsBundle } from "./types";

export const DOCS_EN: DocsBundle = {
  title: "MHost Built-in Documentation",
  subtitle: "Practical guides to manage servers, resellers, clients, webmail, anti-spam, DNS, migrations, and security.",
  searchPlaceholder: "Search documentation...",
  emptyResult: (q) => `No topics found for "${q}".`,
  sections: [
    {
      id: "start",
      label: "Getting Started",
      cards: [
        {
          title: "3-Tier Hierarchy (Root → Reseller → Client)",
          points: [
            "Root (Admin): full server control, firewall, PHP, LTS security updates, sub-admins, global logs, and migrations.",
            "Reseller (Sub-root): creates and manages its own clients, plans, and domains with 1-click Access account.",
            "Client: manages PHP, SSL, email, databases, DNS, Laravel, Node.js, Docker, and logs for its own websites.",
          ],
        },
        {
          title: "Plans, Quotas & 1-Click Updates",
          points: [
            "Create plans in GB or MB under Plans & Quotas or directly via + New inside Clients and Subscriptions.",
            "Use Access account to impersonate any reseller or client and return to your previous level in 1 click.",
            "Keep MHost up to date under Services & PHP → Update Center → Update MHost.",
          ],
        },
      ],
    },
    {
      id: "webmail",
      label: "MHost Mail (/mail)",
      cards: [
        {
          title: "Unified Inbox & External Accounts",
          points: [
            "Open the built-in webmail at /mail with simultaneous support for local mailboxes and external IMAP/SMTP accounts (Gmail, Outlook, iCloud, and custom servers).",
            "Pick a custom color per account and toggle Unified Inbox between showing the mailbox badge or compact color-bar highlighting.",
            "Work faster with VIP senders, quick filters, built-in translation, collapsible attachments, light/dark mode, and Print / Save as PDF.",
          ],
        },
        {
          title: "Anti-Phishing & Anti-Scam Analyzer (Verify)",
          points: [
            "Click Verify on any email to run a 6-layer inspection: live Rspamd score, SPF/DKIM/DMARC, brand impersonation, social engineering/extortion, Spamhaus DBL, RDAP domain age, and evasion techniques.",
            "Act directly from the card: Mark as Legitimate (trains BAYES_HAM), + Whitelist, or Block domain + Delete.",
            "Use Spam / Scam to train Rspamd (BAYES_SPAM), add the sender/domain to the global blacklist, and move or delete the message.",
          ],
        },
      ],
    },
    {
      id: "mail",
      label: "Email & Anti-Spam",
      cards: [
        {
          title: "SSO, Apple Autoconfig & Manual Setup",
          points: [
            "1-click Single Sign-On (SSO) into Roundcube (/webmail/) and phpMyAdmin (/phpmyadmin/) with no re-login.",
            "In each mailbox's Configure modal, download the Apple .mobileconfig profile (macOS/iOS) or copy IMAP (993 SSL) and SMTP (465 SSL / 587 STARTTLS) details.",
            "Monitor real per-mailbox disk usage live and rely on automatic daily trash/spam cleanup.",
          ],
        },
        {
          title: "Global Anti-Spam (Rspamd + Redis Bayes + ClamAV)",
          points: [
            "MHost ships ready out of the box with 5 public .cf rulesets (258+ rules), 98 initial blocked senders, global Blacklist/Whitelist, and ClamAV antivirus.",
            "Use the Global Inbox Scanner (Admin) inside Anti-Spam to scan all server inboxes or a single inbox with bulk actions (learn spam, block, delete, or mark legitimate).",
            "Tune Spam (add_header), Greylist, and Reject thresholds directly from the panel without restarting mail services.",
          ],
        },
      ],
    },
    {
      id: "dns",
      label: "DNS & Cloudflare",
      cards: [
        {
          title: "Connect Cloudflare Account (once for all domains)",
          points: [
            "In DNS & Zones, paste an API Token with Zone:Read, DNS:Edit, Zone Settings:Edit, and Cache Purge (All zones).",
            "The token is encrypted with AES-256-GCM and enables record editing, Purge Cache, Dev Mode, and Under Attack mode.",
            "Click Point to this server to automatically set A records (@ and www) to your VPS public IP.",
          ],
          link: { label: "Open Cloudflare API Tokens", href: "https://dash.cloudflare.com/profile/api-tokens" },
        },
        {
          title: "Local DNS (BIND9)",
          points: [
            "Optional for domains outside Cloudflare. Only Root can install BIND9 on demand and open port 53.",
            "Once enabled by Root, resellers and clients can create and edit local zones for their domains.",
          ],
        },
      ],
    },
    {
      id: "apps",
      label: "Laravel, Node & Docker",
      cards: [
        {
          title: "Per-Domain Laravel",
          points: [
            "Auto-detects Laravel apps, configures /public docroot, runs Artisan (migrate, cache, optimize), and edits .env with automatic backup.",
          ],
        },
        {
          title: "Node.js (PM2) & Docker",
          points: [
            "Global installation of PM2 and Docker Engine is restricted to Root.",
            "Once active, each domain can manage PM2 processes, containers, and view live logs.",
          ],
        },
      ],
    },
    {
      id: "migrate",
      label: "Universal Migration",
      cards: [
        {
          title: "Automatic Server Detection",
          points: [
            "Auto-detects Plesk, cPanel/WHM, DirectAdmin, CyberPanel, Linux panels, and standalone Linux servers (Nginx/Apache).",
            "Migrates plans and quotas, resellers, clients, files, MariaDB/MySQL databases, mailboxes, and Rspamd rules.",
            "For SSH keys, use a dedicated passphrase-free key (-N \"\") or SSH Username + Password.",
          ],
        },
        {
          title: "Safe DNS Cutover",
          points: [
            "Cloudflare IP switching is only unlocked in Step 4 after migration finishes and with your explicit confirmation.",
            "Only A records (@ and www) are updated — MX, TXT, SPF, DKIM, and Proxy settings are preserved.",
          ],
        },
      ],
    },
    {
      id: "sec",
      label: "Security & Notifications",
      cards: [
        {
          title: "Firewall, Whitelist & Under Attack Mode",
          points: [
            "Always add your IP to the anti-lockout Whitelist before applying restrictive firewall profiles.",
            "Under Attack Mode hardens Fail2ban/iptables and can simultaneously enable Under Attack across all connected Cloudflare zones.",
            "Login is protected by rate limiting (max 5 failed attempts per 15 minutes) with full history in Logs & Audit.",
          ],
        },
        {
          title: "Notifications (Browser, Authenticated SMTP & Orkesio)",
          points: [
            "Configure your email and WhatsApp in Profile & Notifications.",
            "Emails use Authenticated SMTP (SSL/TLS) and WhatsApp natively supports Orkesio (UAZAPI), Evolution API, and JSON Webhooks.",
          ],
        },
      ],
    },
    {
      id: "license",
      label: "About & License (GPL-3.0)",
      cards: [
        {
          title: "Open-Source License — GNU GPL v3.0",
          points: [
            "MHost is free software distributed under the GNU General Public License v3.0 (GPL-3.0), the same license as its base engine HestiaCP.",
            "You are free to use MHost commercially for web hosting, reselling, support, and consulting.",
            "Any public redistribution or modification of the source code must retain the GPL-3.0 license and original credits.",
          ],
          link: { label: "Read full GPL-3.0 license (GNU)", href: "https://www.gnu.org/licenses/gpl-3.0.html" },
        },
        {
          title: "Author & Official Repository",
          points: [
            "Developed by Ricardo Macari focusing on modern UX, native MHost Mail, advanced anti-spam/anti-phishing, native Cloudflare, 3-tier RBAC, and universal migration.",
            "Built on the open-source HestiaCP (GPL-3.0) engine for Linux service orchestration (Nginx, Apache, PHP-FPM, MariaDB, Exim4, Dovecot, and Fail2ban).",
          ],
          link: { label: "Official MHost repository on GitHub", href: "https://github.com/rmacari/MHost" },
        },
      ],
    },
  ],
};
