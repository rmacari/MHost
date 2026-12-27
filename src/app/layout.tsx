import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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
    "Painel próprio e open-source para gerenciar servidores Linux/HestiaCP, sites, bancos, e-mails e migração do Plesk.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#F6F8F7] text-[#111715] font-sans">
        {children}
      </body>
    </html>
  );
}
