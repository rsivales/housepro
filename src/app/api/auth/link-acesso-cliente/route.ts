import { NextResponse } from "next/server";

import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { houseproEmailShell } from "@/lib/email-template";
import { emailDeliveryCredentials } from "@/lib/email-delivery";

/**
 * Link de acesso (magic link) para a conta de cliente em /cliente/entrar.
 * Antes chamava-se `supabase.auth.signInWithOtp` diretamente do browser: o
 * Supabase enviava o próprio email — em inglês, com o branding dele e a
 * menção "powered by Supabase", que não faz sentido para um cliente que
 * nunca ouviu falar da ferramenta. Passa a ser gerado no servidor e
 * enviado pelo Resend, com o design da marca HousePro.
 *
 * Mantém o comportamento anterior de criar conta automaticamente quando o
 * email ainda não existe (tal como o signInWithOtp sem
 * `shouldCreateUser:false`). Resposta genérica sempre, para não revelar se
 * um email já tem conta.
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

  const { origin } = new URL(request.url);
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo: `${origin}/auth/callback?next=/cliente/favoritos` },
  });

  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error("link-acesso-cliente: generateLink falhou", error?.message);
    return GENERIC_OK;
  }
  // Não usa o action_link do Supabase: confirma só por ser carregado (GET),
  // o que scanners de email consomem antes do clique real e faz o link
  // parecer expirado. /auth/confirmar só confirma após clique explícito.
  const link = `${origin}/auth/confirmar?token_hash=${encodeURIComponent(tokenHash)}&type=magiclink&next=${encodeURIComponent("/cliente/favoritos")}`;

  const delivery = await emailDeliveryCredentials();
  if (!delivery.enabled || !delivery.apiKey || !delivery.sender) {
    console.error("link-acesso-cliente: Resend não está configurado (RESEND_API_KEY/LEAD_FROM_EMAIL)");
    return GENERIC_OK;
  }

  const subject = "O seu link de acesso · HousePro";
  const bodyHtml = `<h1 style="font-size:26px;line-height:1.25;margin:0 0 24px">O seu link de acesso</h1>` +
    `<p style="font-size:16px;line-height:1.7">Pediu para entrar na sua conta HousePro. Este link é válido por pouco tempo e só pode ser usado uma vez.</p>` +
    `<div style="padding-top:24px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#b91c28" style="border-radius:8px">` +
    `<a href="${link}" style="display:inline-block;padding:14px 22px;color:white;text-decoration:none;font-weight:bold">Entrar na minha conta</a>` +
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
    console.error("link-acesso-cliente: envio via Resend falhou", err);
  }

  return GENERIC_OK;
}
