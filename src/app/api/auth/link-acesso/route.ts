import { NextResponse } from "next/server";

import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { houseproEmailShell } from "@/lib/email-template";
import { emailDeliveryCredentials } from "@/lib/email-delivery";

/**
 * Link de acesso (magic link) para a entrada de consultores/staff em
 * /entrar — "Receber link por email". Antes chamava-se
 * `supabase.auth.signInWithOtp` diretamente do browser: o Supabase enviava
 * o próprio email (template/branding genéricos) e, sem perfil associado ao
 * email, o `/auth/callback` caía por omissão na área de cliente
 * (`/cliente/favoritos`) — uma conta de staff podia acabar ali.
 *
 * Agora só gera e envia o link quando já existe um perfil ativo para o
 * email (nunca cria conta nova aqui, tal como `shouldCreateUser:false`
 * fazia antes) e fixa sempre o destino em `/app`. Sem perfil, responde
 * {ok:true} sem enviar nada — nunca cai na área de cliente nem revela se a
 * conta existe.
 */
export async function POST(request: Request) {
  const GENERIC_OK = NextResponse.json({ ok: true });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return NextResponse.json({ error: "missing_email" }, { status: 422 });
  }
  if (!hasServiceRole()) {
    return NextResponse.json({ error: "service_role_missing" }, { status: 501 });
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, active")
    .eq("email", email)
    .maybeSingle();
  if (!profile || profile.active === false) {
    // Sem perfil de staff (ou suspenso) — nunca gera/envia o link. Impede
    // que uma conta sem perfil caia na área de cliente, e não revela se o
    // email existe.
    return GENERIC_OK;
  }

  const { origin } = new URL(request.url);
  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: `${origin}/auth/callback?next=/app` },
  });

  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error("link-acesso: generateLink falhou", error?.message);
    return GENERIC_OK;
  }
  // Não usa o action_link do Supabase: confirma só por ser carregado (GET),
  // o que scanners de email consomem antes do clique real e faz o link
  // parecer expirado. /auth/confirmar só confirma após clique explícito.
  const link = `${origin}/auth/confirmar?token_hash=${encodeURIComponent(tokenHash)}&type=magiclink&next=${encodeURIComponent("/app")}`;

  const delivery = await emailDeliveryCredentials();
  if (!delivery.enabled || !delivery.apiKey || !delivery.sender) {
    console.error("link-acesso: Resend não está configurado (RESEND_API_KEY/LEAD_FROM_EMAIL)");
    return GENERIC_OK;
  }

  const subject = "O seu link de acesso · HousePro";
  const bodyHtml = `<h1 style="font-size:26px;line-height:1.25;margin:0 0 24px">O seu link de acesso</h1>` +
    `<p style="font-size:16px;line-height:1.7">Pediu para entrar no Helix sem palavra-passe. Este link é válido por pouco tempo e só pode ser usado uma vez.</p>` +
    `<div style="padding-top:24px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#b91c28" style="border-radius:8px">` +
    `<a href="${link}" style="display:inline-block;padding:14px 22px;color:white;text-decoration:none;font-weight:bold">Entrar no Helix</a>` +
    `</td></tr></table></div>` +
    `<p style="font-size:13px;line-height:1.6;color:#64748b;padding-top:20px">Se não foi você a pedir, pode ignorar este email.<br>Se o botão não funcionar, copie este endereço para o navegador:<br><span style="word-break:break-all">${link}</span></p>`;
  const html = houseproEmailShell(subject, bodyHtml);

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${delivery.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: delivery.sender,
        reply_to: delivery.notifyEmail,
        to: [email],
        subject,
        html,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    console.error("link-acesso: envio via Resend falhou", err);
  }

  return GENERIC_OK;
}
