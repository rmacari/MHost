import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import {
  applyDomainWaf,
  enableRecommendedWebShield,
  getWebShieldState,
  quarantineFinding,
  resetFail2banTimings,
  saveFail2banTimings,
  saveScanSchedule,
  setScanSchedule,
  startWebMalwareScanAsync,
  syncFail2banWebJails,
  whitelistFinding,
  type DomainWafRules,
  type Fail2banTimingConfig,
  type ScanScheduleConfig,
  type WafMode,
  type WebShieldJailId,
} from "@/lib/panel/web-shield";

export async function GET() {
  const session = await getSessionContext();
  if (!session) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  if (session.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  }

  try {
    const state = await getWebShieldState();
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar MHost Web Shield." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const session = await getSessionContext();
  if (!session) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  if (session.effectiveRole !== "admin") {
    return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "");

    if (action === "enable-recommended") {
      const res = await enableRecommendedWebShield();
      const state = await getWebShieldState();
      return NextResponse.json({
        message: `MHost Web Shield ativado com sucesso (${res.enabledDomains} domínios protegidos + 3 jails Fail2ban + scan semanal ClamAV).`,
        state,
      });
    }

    if (action === "toggle-jail") {
      const jailId = String(body.jailId || "") as WebShieldJailId;
      const enabled = Boolean(body.enabled);
      if (!["mhost-wp-login", "mhost-web-scanner", "mhost-xmlrpc-flood"].includes(jailId)) {
        return NextResponse.json({ error: "Jail inválida." }, { status: 400 });
      }
      const current = await getWebShieldState();
      const nextJails: Record<WebShieldJailId, boolean> = {
        "mhost-wp-login": false,
        "mhost-web-scanner": false,
        "mhost-xmlrpc-flood": false,
      };
      for (const j of current.jails) nextJails[j.id] = j.enabled;
      nextJails[jailId] = enabled;

      await syncFail2banWebJails(nextJails);
      const state = await getWebShieldState();
      return NextResponse.json({
        message: `Jail ${jailId} ${enabled ? "ativada" : "desativada"} com sucesso.`,
        state,
      });
    }

    if (action === "set-domain-waf") {
      const owner = String(body.owner || "");
      const domain = String(body.domain || "");
      const mode = String(body.mode || "off") as WafMode;
      if (!["off", "monitor", "block"].includes(mode)) {
        return NextResponse.json({ error: "Modo WAF inválido." }, { status: 400 });
      }
      const rawRules = (body.rules || {}) as Partial<DomainWafRules>;
      const rules: DomainWafRules = {
        sensitiveFiles: rawRules.sensitiveFiles !== false,
        phpInUploads: rawRules.phpInUploads !== false,
        blockXmlRpc: Boolean(rawRules.blockXmlRpc),
        sqliTraversal: rawRules.sqliTraversal !== false,
      };

      await applyDomainWaf(owner, domain, mode, rules);
      const state = await getWebShieldState();
      return NextResponse.json({
        message: `WAF de ${domain} atualizado para ${mode === "off" ? "Desligado" : mode === "monitor" ? "Monitorar" : "Bloquear"}.`,
        state,
      });
    }

    if (action === "run-scan") {
      const { started } = startWebMalwareScanAsync();
      const state = await getWebShieldState();
      return NextResponse.json({
        message: started
          ? "Varredura ClamAV iniciada em segundo plano. O resultado aparecerá automaticamente aqui."
          : "Já existe uma varredura ClamAV em andamento.",
        state,
      });
    }

    if (action === "toggle-scan-schedule") {
      const enabled = setScanSchedule(Boolean(body.enabled));
      const state = await getWebShieldState();
      return NextResponse.json({
        message: enabled ? "Varredura automática ClamAV ativada." : "Varredura automática desativada.",
        state,
      });
    }

    if (action === "save-scan-schedule") {
      const sched = saveScanSchedule((body.schedule || {}) as Partial<ScanScheduleConfig>);
      const state = await getWebShieldState();
      return NextResponse.json({
        message:
          sched.frequency === "off"
            ? "Agendamento automático da varredura ClamAV desativado."
            : "Agendamento automático da varredura ClamAV salvo com sucesso.",
        state,
      });
    }

    if (action === "quarantine-file") {
      const fullPath = String(body.fullPath || "");
      const res = quarantineFinding(fullPath);
      const state = await getWebShieldState();
      return NextResponse.json({
        message: `Arquivo isolado em quarentena: ${res.quarantinedTo}`,
        state,
      });
    }

    if (action === "whitelist-finding") {
      const fullPath = String(body.fullPath || "");
      whitelistFinding(fullPath);
      const state = await getWebShieldState();
      return NextResponse.json({
        message: "Arquivo marcado como legítimo (ignorado em futuras varreduras).",
        state,
      });
    }

    if (action === "save-ban-timings") {
      const timings = (body.timings || {}) as Partial<Fail2banTimingConfig>;
      await saveFail2banTimings(timings);
      const state = await getWebShieldState();
      return NextResponse.json({
        message: "Tempos de ban do Fail2ban salvos, validados e aplicados com sucesso.",
        state,
      });
    }

    if (action === "reset-ban-timings") {
      await resetFail2banTimings();
      const state = await getWebShieldState();
      return NextResponse.json({
        message: "Tempos de ban restaurados para o padrão recomendado.",
        state,
      });
    }

    return NextResponse.json({ error: "Ação desconhecida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao processar ação do Web Shield." },
      { status: 500 }
    );
  }
}
