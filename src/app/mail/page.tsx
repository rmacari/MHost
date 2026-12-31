import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { MHostLoadingSplash } from "@/components/MHostLoadingSplash";
import { MHostWebmail } from "@/components/MHostWebmail";

export async function generateMetadata(): Promise<Metadata> {
  const hdrs = await headers();
  const rawHost = (hdrs.get("x-forwarded-host") || hdrs.get("host") || "")
    .split(",")[0]
    .split(":")[0]
    .trim()
    .toLowerCase();
  const proto = (hdrs.get("x-forwarded-proto") || "https").split(",")[0].trim() || "https";
  const cleanDomain = rawHost.replace(/^(webmail|mail|www)\./, "");
  const hasDomain = Boolean(cleanDomain && cleanDomain.includes("."));

  const title = hasDomain ? `Webmail — ${cleanDomain}` : "Webmail";
  const description = hasDomain
    ? `Acesse sua caixa de entrada e envie e-mails com segurança em ${cleanDomain}.`
    : "Acesse sua caixa de entrada e envie e-mails com segurança.";

  const origin = rawHost ? `${proto}://${rawHost}` : "";
  const ogImageUrl = origin
    ? `${origin}/api/mail/og-image${hasDomain ? `?domain=${encodeURIComponent(cleanDomain)}` : ""}`
    : `/api/mail/og-image${hasDomain ? `?domain=${encodeURIComponent(cleanDomain)}` : ""}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: hasDomain ? `Webmail · ${cleanDomain}` : "Webmail",
      type: "website",
      ...(origin ? { url: origin } : {}),
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

export default function MailPage() {
  return (
    <Suspense fallback={<MHostLoadingSplash variant="mail" />}>
      <MHostWebmail />
    </Suspense>
  );
}
