import { ImageResponse } from "next/og";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawDom = (url.searchParams.get("domain") || "").trim().toLowerCase();
  const safeDom = /^[a-z0-9.-]{1,80}$/.test(rawDom) && rawDom.includes(".") ? rawDom : "";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: "linear-gradient(135deg, #0d2a30 0%, #0b131d 52%, #070c12 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Top Teal Accent Bar */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "8px",
            background: "#14b8a6",
            display: "flex",
          }}
        />

        {/* Header: MHost Mail Logo + Badge */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                width: "76px",
                height: "76px",
                borderRadius: "20px",
                background: "#0e2228",
                border: "2px solid #1f5c63",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="50" height="50" viewBox="0 0 42 42" fill="none">
                <path d="M5 31L13.5 10L21 22.5L12.5 31H5Z" fill="#0d9488" />
                <path d="M21 22.5L28.5 10L37 31H29.5L21 22.5Z" fill="#0f766e" />
                <path d="M13.5 10L21 22.5L28.5 10L21 15.5L13.5 10Z" fill="#5eead4" />
              </svg>
            </div>
            <div style={{ display: "flex", alignItems: "baseline", fontSize: "38px", fontWeight: 800, letterSpacing: "-0.02em" }}>
              <span style={{ color: "#f8fafc" }}>M</span>
              <span style={{ color: "#2dd4bf" }}>Host</span>
              <span style={{ color: "#94a3b8", fontWeight: 600, fontSize: "32px", marginLeft: "10px" }}>Mail</span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              background: "#0d262b",
              border: "1.5px solid #1d4e56",
              color: "#5eead4",
              borderRadius: "999px",
              padding: "10px 22px",
              fontSize: "18px",
              fontWeight: 700,
              letterSpacing: "0.04em",
            }}
          >
            WEBMAIL SEGURO · IMAP / TLS
          </div>
        </div>

        {/* Middle: Title + Client Domain */}
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ fontSize: "64px", fontWeight: 800, color: "#f8fafc", letterSpacing: "-0.02em", lineHeight: 1.05 }}>
            Webmail
          </div>
          {safeDom ? (
            <div style={{ fontSize: "40px", fontWeight: 700, color: "#2dd4bf", fontFamily: "monospace" }}>
              {safeDom}
            </div>
          ) : null}
          <div style={{ fontSize: "24px", color: "#94a3b8", maxWidth: "880px", lineHeight: 1.4, marginTop: "6px" }}>
            Acesse sua caixa de entrada, leia e envie mensagens com proteção anti-spam e conexão criptografada.
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: "22px",
            borderTop: "1.5px solid #1c2a3a",
            fontSize: "20px",
            color: "#64748b",
          }}
        >
          <div style={{ display: "flex", color: "#94a3b8", fontFamily: "monospace" }}>
            {safeDom ? `webmail.${safeDom}  ·  ${safeDom}/mail` : "Acesso direto à sua caixa de entrada"}
          </div>
          <div style={{ display: "flex", color: "#5eead4", fontWeight: 600 }}>Conexão SSL/TLS</div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
      },
    },
  );
}
