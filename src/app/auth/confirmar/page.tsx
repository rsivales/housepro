"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, KeyRound, Loader2 } from "lucide-react";
import type { EmailOtpType } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/client";
import { safeAuthNext } from "@/lib/auth/navigation";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

type Status = "loading" | "ready" | "verifying" | "error";

type Params = {
  tokenHash: string;
  type: string;
  next: string;
  backHref: string;
};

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
 *
 * Os parâmetros são lidos em useEffect (não no corpo do render) — ler
 * window.location diretamente durante a renderização deixava o botão
 * preso em "disabled" mesmo com os parâmetros corretos na URL.
 */
export default function ConfirmarAcessoPage() {
  const started = useRef(false);
  const [status, setStatus] = useState<Status>("loading");
  const [params, setParams] = useState<Params | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const search = new URLSearchParams(window.location.search);
    const tokenHash = search.get("token_hash") ?? "";
    const type = search.get("type") ?? "";
    const next = safeAuthNext(search.get("next"));
    const backHref = next.startsWith("/cliente") ? "/cliente/entrar" : "/entrar";
    setParams({ tokenHash, type, next, backHref });
    setStatus(tokenHash && type ? "ready" : "error");
  }, []);

  async function confirmar() {
    if (!params?.tokenHash || !params.type) {
      setStatus("error");
      return;
    }
    setStatus("verifying");
    try {
      const supabase = createClient({ detectSessionInUrl: false });
      const { error } = await supabase.auth.verifyOtp({
        type: params.type as EmailOtpType,
        token_hash: params.tokenHash,
      });
      if (error) throw error;
      window.location.replace(params.next);
    } catch {
      setStatus("error");
    }
  }

  const backHref = params?.backHref ?? "/entrar";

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
              disabled={status !== "ready"}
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
