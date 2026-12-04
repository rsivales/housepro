import { NextResponse } from "next/server";

import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { houseproEmailShell } from "@/lib/email-template";
import { emailDeliveryCredentials } from "@/lib/email-delivery";

/**
 * Pedido de recuperação de palavra-passe para consultores/staff (fluxo
 * "Esqueci a palavra-passe" em /entrar). Em vez de `resetPasswordForEmail`
 * (que faz o Supabase enviar o próprio email, com o template e branding
 * genéricos dele), geramos o link no servidor com `generateLink` e enviamos
 * nós o email via Resend, com o design da marca.
 *
 * O email NÃO usa o `action_link` do Supabase diretamente — esse link
 * confirma o token de uso único só por ser carregado (um simples GET), o
 * que scanners de segurança de email (Gmail, Outlook Safe Links, etc.)
 * disparam sozinhos antes do destinatário clicar, consumindo o token e
 * fazendo o link parecer "expirado" em segundos. Em vez disso, o email
 * aponta para /auth/confirmar (token_hash+type em query), que só confirma
 * depois de um clique explícito em "Continuar" — um GET a essa página não
 * consome nada.
 *
 * Responde sempre {ok:true}, exista ou não a conta, para não revelar emails
 * registados a quem testa o formulário.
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
    type: "recovery",
    email,
    options: { redirectTo: `${origin}/auth/callback?next=/entrar/nova-password` },
  });

  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    // Inclui "email não encontrado" — resposta genérica de qualquer forma.
    console.error("recuperar-password: generateLink falhou", error?.message);
    return GENERIC_OK;
  }
  const link = `${origin}/auth/confirmar?token_hash=${encodeURIComponent(tokenHash)}&type=recovery&next=${encodeURIComponent("/entrar/nova-password")}`;

  const delivery = await emailDeliveryCredentials();
  if (!delivery.enabled || !delivery.apiKey || !delivery.sender) {
    console.error("recuperar-password: Resend não está configurado (RESEND_API_KEY/LEAD_FROM_EMAIL)");
    return GENERIC_OK;
  }

  const subject = "Recuperar acesso · HousePro";
  const bodyHtml = `<h1 style="font-size:26px;line-height:1.25;margin:0 0 24px">Recuperar acesso</h1>` +
    `<p style="font-size:16px;line-height:1.7">Recebemos um pedido para definir uma nova palavra-passe da sua conta HousePro. ` +
    `Se não foi você a pedir, pode ignorar este email — a sua palavra-passe atual mantém-se.</p>` +
    `<div style="padding-top:24px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#b91c28" style="border-radius:8px">` +
    `<a href="${link}" style="display:inline-block;padding:14px 22px;color:white;text-decoration:none;font-weight:bold">Definir nova palavra-passe</a>` +
    `</td></tr></table></div>` +
    `<p style="font-size:13px;line-height:1.6;color:#64748b;padding-top:20px">O link expira em pouco tempo e só pode ser usado uma vez. ` +
    `Se o botão não funcionar, copie este endereço para o navegador:<br><span style="word-break:break-all">${link}</span></p>`;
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
    console.error("recuperar-password: envio via Resend falhou", err);
  }

  return GENERIC_OK;
}
