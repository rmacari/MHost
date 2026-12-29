import type { DocsBundle } from "./types";

export const DOCS_ES: DocsBundle = {
  title: "Documentación Integrada de MHost",
  subtitle: "Guías prácticas para administrar servidores, revendedores, clientes, webmail, anti-spam, DNS, migraciones y seguridad.",
  searchPlaceholder: "Buscar en la documentación...",
  emptyResult: (q) => `No se encontraron temas para "${q}".`,
  sections: [
    {
      id: "start",
      label: "Primeros Pasos",
      cards: [
        {
          title: "Jerarquía en 3 Niveles (Root → Revendedor → Cliente)",
          points: [
            "Root (Admin): control total del servidor, firewall, PHP, actualizaciones de seguridad LTS, sub-admins, logs globales y migraciones.",
            "Revendedor (Sub-root): crea y gestiona sus propios clientes, planes y dominios con acceso en 1 clic.",
            "Cliente: controla PHP, SSL, correos, bases de datos, DNS, Laravel, Node.js, Docker y logs de sus propios sitios.",
          ],
        },
        {
          title: "Planes, Cuotas y Actualizaciones en 1 Clic",
          points: [
            "Crea planes en GB o MB en Planes y Cuotas o directamente con + Nuevo dentro de Clientes y Suscripciones.",
            "Usa Acceder a la cuenta para navegar como cualquier revendedor o cliente y volver al nivel anterior en 1 clic.",
            "Mantén MHost actualizado en Servicios y PHP → Central de Actualizaciones → Actualizar MHost.",
          ],
        },
      ],
    },
    {
      id: "webmail",
      label: "MHost Mail (/mail)",
      cards: [
        {
          title: "Bandeja Unificada y Cuentas Externas",
          points: [
            "Accede al webmail nativo en /mail con soporte simultáneo para buzones locales y cuentas externas IMAP/SMTP (Gmail, Outlook, iCloud y servidores propios).",
            "Personaliza el color de cada cuenta y elige en la Bandeja Unificada entre mostrar la etiqueta (badge) del buzón o el modo compacto con barra lateral de color.",
            "Trabaja más rápido con remitentes VIP, filtros rápidos, traducción integrada, adjuntos colapsables, modo claro/oscuro e Imprimir / Guardar en PDF.",
          ],
        },
        {
          title: "Analizador Anti-Phishing y Anti-Scam (Verificar)",
          points: [
            "Haz clic en Verificar en cualquier correo para ejecutar un análisis en 6 capas: puntuación real de Rspamd, SPF/DKIM/DMARC, suplantación de marca, ingeniería social/extorsión, Spamhaus DBL, antigüedad del dominio RDAP y técnicas de evasión.",
            "Actúa desde la misma tarjeta: Marcar como Legítimo (entrena BAYES_HAM), + Whitelist o Bloquear dominio + Eliminar.",
            "El botón Spam / Scam entrena Rspamd (BAYES_SPAM), añade el remitente/dominio a la lista negra global y mueve o elimina el mensaje.",
          ],
        },
      ],
    },
    {
      id: "mail",
      label: "Correo y Anti-Spam",
      cards: [
        {
          title: "SSO, Autoconfig Apple y Configuración Manual",
          points: [
            "Acceso en 1 clic (SSO) a Roundcube (/webmail/) y phpMyAdmin (/phpmyadmin/) sin volver a iniciar sesión.",
            "En Configurar de cada buzón, descarga el perfil .mobileconfig (macOS/iOS) o copia IMAP (993 SSL) y SMTP (465 SSL / 587 STARTTLS).",
            "Supervisa el uso real de disco por buzón en tiempo real y cuenta con limpieza diaria automática de papelera/spam.",
          ],
        },
        {
          title: "Anti-Spam Global (Rspamd + Redis Bayes + ClamAV)",
          points: [
            "MHost incluye de fábrica 5 archivos .cf públicos (258+ reglas), 98 bloqueos iniciales, Blacklist/Whitelist global y antivirus ClamAV.",
            "Usa el Escáner Global de Bandejas (Admin) dentro de Anti-Spam para analizar todos los buzones del servidor o uno específico con acciones masivas (aprender spam, bloquear, eliminar o marcar legítimo).",
            "Ajusta límites de Spam (add_header), Greylist y Reject desde el panel sin reiniciar el servicio de correo.",
          ],
        },
      ],
    },
    {
      id: "dns",
      label: "DNS y Cloudflare",
      cards: [
        {
          title: "Conectar Cuenta Cloudflare (1 vez para todos los dominios)",
          points: [
            "En DNS y Zonas, pega un API Token con Zone:Read, DNS:Edit, Zone Settings:Edit y Cache Purge (All zones).",
            "El token se cifra con AES-256-GCM y habilita gestión de registros, Purge Cache, Modo Dev y Under Attack.",
            "Usa Apuntar a este servidor para configurar registros A (@ y www) automáticamente con la IP pública del VPS.",
          ],
          link: { label: "Abrir Cloudflare API Tokens", href: "https://dash.cloudflare.com/profile/api-tokens" },
        },
        {
          title: "DNS Local (BIND9)",
          points: [
            "Opcional para dominios fuera de Cloudflare. Solo Root puede instalar BIND9 bajo demanda y abrir el puerto 53.",
            "Una vez activo por Root, revendedores y clientes pueden crear y editar zonas locales de sus dominios.",
          ],
        },
      ],
    },
    {
      id: "apps",
      label: "Laravel, Node y Docker",
      cards: [
        {
          title: "Laravel por Dominio",
          points: [
            "Detecta proyectos Laravel automáticamente, configura docroot /public, ejecuta Artisan (migrate, cache, optimize) y edita .env con respaldo.",
          ],
        },
        {
          title: "Node.js (PM2) y Docker",
          points: [
            "La instalación global de PM2 y Docker Engine es exclusiva de Root.",
            "Con los módulos activos, cada dominio puede gestionar procesos PM2, contenedores y consultar logs en vivo.",
          ],
        },
      ],
    },
    {
      id: "migrate",
      label: "Migración Universal",
      cards: [
        {
          title: "Autodetección de Servidores",
          points: [
            "Detecta automáticamente Plesk, cPanel/WHM, DirectAdmin, CyberPanel, paneles Linux y servidores Linux sin panel (Nginx/Apache).",
            "Migra planes y cuotas, revendedores, clientes, archivos, bases MariaDB/MySQL, buzones de correo y reglas Rspamd.",
            "Para claves SSH, usa una clave dedicada sin passphrase (-N \"\") o Usuario + Contraseña SSH.",
          ],
        },
        {
          title: "Cambio Seguro de DNS (Cutover)",
          points: [
            "El cambio de IP en Cloudflare solo se habilita en el Paso 4 al terminar la migración y tras tu confirmación explícita.",
            "Solo se actualizan registros A (@ y www) — MX, TXT, SPF, DKIM y Proxy se conservan intactos.",
          ],
        },
      ],
    },
    {
      id: "sec",
      label: "Seguridad y Notificaciones",
      cards: [
        {
          title: "Firewall, Whitelist y Modo Bajo Ataque",
          points: [
            "Protege siempre tu IP en la Whitelist antibloqueo antes de aplicar perfiles restrictivos.",
            "El Modo Bajo Ataque endurece Fail2ban/iptables y puede activar simultáneamente Under Attack en todas las zonas Cloudflare conectadas.",
            "Inicio de sesión protegido por Rate-Limiting (máx. 5 intentos fallidos cada 15 minutos) y auditoría completa en Logs y Auditoría.",
          ],
        },
        {
          title: "Notificaciones (Navegador, SMTP Autenticado y Orkesio)",
          points: [
            "Configura tu correo y WhatsApp en Perfil y Notificaciones.",
            "Correos enviados por SMTP Autenticado (SSL/TLS) y WhatsApp con soporte nativo para Orkesio (UAZAPI), Evolution API y Webhook JSON.",
          ],
        },
      ],
    },
    {
      id: "license",
      label: "Acerca de y Licencia (GPL-3.0)",
      cards: [
        {
          title: "Licencia Open-Source — GNU GPL v3.0",
          points: [
            "MHost es software libre distribuido bajo la licencia GNU General Public License v3.0 (GPL-3.0), la misma del motor base HestiaCP.",
            "Tienes total libertad para usar MHost comercialmente en servicios de hosting, reventa, soporte y consultoría.",
            "Cualquier redistribución o modificación pública del código fuente debe mantener la licencia GPL-3.0 y los créditos originales.",
          ],
          link: { label: "Ver licencia GPL-3.0 completa (GNU)", href: "https://www.gnu.org/licenses/gpl-3.0.html" },
        },
        {
          title: "Autoría y Repositorio Oficial",
          points: [
            "Desarrollado por Ricardo Macari con foco en interfaz moderna, MHost Mail nativo, anti-spam/anti-phishing avanzado, Cloudflare nativo, RBAC en 3 niveles y migración universal.",
            "Basado en el fork open-source HestiaCP (GPL-3.0) para orquestación de servicios Linux (Nginx, Apache, PHP-FPM, MariaDB, Exim4, Dovecot y Fail2ban).",
          ],
          link: { label: "Repositorio oficial MHost en GitHub", href: "https://github.com/rmacari/MHost" },
        },
      ],
    },
  ],
};
