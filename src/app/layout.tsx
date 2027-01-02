import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { DialogProvider } from "@/components/DialogProvider";
import { I18nProvider } from "@/i18n/context";
import { normalizeLocale } from "@/i18n";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "MHost — Painel de Infraestrutura & Hosting",
  description:
    "Painel próprio e open-source para gerenciar revendas, clientes, domínios, Cloudflare, Laravel, Node.js, Docker, Firewall e Anti-Spam.",
};

const themeInitScript = `
(function(){
  try {
    var raw = localStorage.getItem('mhost-theme');
    var mode = (raw === 'dark' || raw === 'light' || raw === 'auto') ? raw : 'auto';
    document.documentElement.dataset.themeMode = mode;
    if (mode === 'dark' || (mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
    }
    var cs = localStorage.getItem('mhost-card-style');
    document.documentElement.dataset.cardStyle = cs === 'clean' ? 'clean' : 'accent';
    var sc = localStorage.getItem('mhost-card-scope');
    document.documentElement.dataset.cardScope = sc === 'domains' ? 'domains' : 'all';
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full bg-[#F4F6F9] text-slate-900 font-sans">
        <I18nProvider initialLocale={normalizeLocale(process.env.MHOST_DEFAULT_LANG)}>
          <DialogProvider>
            {children}
          </DialogProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
