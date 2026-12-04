"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, KeyRound, Loader2 } from "lucide-react";
import type { EmailOtpType } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/client";
import { safeAuthNext } from "@/lib/auth/navigation";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

type Status = "idle" | "verifying" | "error";

/**
 * Página intermédia dos links de email gerados no servidor (recuperação de
 * password e link de acesso — ver /api/auth/recuperar-password,
 * /api/auth/link-acesso e /api/auth/link-acesso-cliente). Em vez de o email
 * conter o `action_link` do Supabase (que confirma o token ao ser carregado,
 * num simples GET), o email aponta para aqui com `token_hash`+`type` em
 * query, e só confirmamos ao certificado clique em "Continuar" — um GET a
 * esta página não consome nada.
 *
 * Isto evita que scanners de segurança de email (Gmail, Outlook Safe
 * Links, etc.), que pré-visitam os links antes de o destinatário os abrir,
 * gastem o token de uso único e façam o link parecer expirado em segundos.
 */
export default function ConfirmarAcessoPage() {
  const [status, setStatus] = useState<Status>("idle");
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const tokenHash = params?.get("token_hash") ?? "";
  const type = params?.get("type") ?? "";
  const next = safeAuthNext(params?.get("next") ?? null);
  const backHref = next.startsWith("/cliente") ? "/cliente/entrar" : "/entrar";

  async function confirmar() {
    if (!tokenHash || !type) {
      setStatus("error");
      return;
    }
    setStatus("verifying");
    try {
      const supabase = createClient({ detectSessionInUrl: false });
      const { error } = await supabase.auth.verifyOtp({
        type: type as EmailOtpType,
        token_hash: tokenHash,
      });
      if (error) throw error;
      window.location.replace(next);
    } catch {
      setStatus("error");
    }
  }

  return (
    <main className="hp min-h-dvh bg-background px-6 py-24 text-foreground">
      <div className="mx-auto max-w-md rounded-2xl border bg-card p-8 shadow-sm">
        <Logo className="h-8" />

        {status === "error" ? (
          <>
            <h1 className="mt-6 font-display text-3xl">Não foi possível concluir</h1>
            <p className="mt-4 text-muted-foreground" role="alert">
              O link expirou, já foi utilizado ou é inválido. Peça um novo a partir da entrada.
            </p>
            <Link href={`${backHref}?erro=link`} className="mt-6 inline-block font-semibold text-primary">
              Voltar à entrada
            </Link>
          </>
        ) : (
          <>
            <h1 className="mt-6 flex items-center gap-2 font-display text-3xl">
              <KeyRound className="size-6" /> Confirmar acesso
            </h1>
            <p className="mt-4 text-muted-foreground" role="status">
              Por segurança, confirme que foi você a pedir este link antes de continuarmos.
            </p>
            <Button
              type="button"
              variant="destructive"
              className="mt-6 w-full"
              disabled={status === "verifying" || !tokenHash || !type}
              onClick={confirmar}
            >
              {status === "verifying" ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              {status === "verifying" ? "A confirmar…" : "Continuar"}
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
