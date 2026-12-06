"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { resolveLoginEmail, usernameMessage } from "@/lib/auth/username";
import { limpiarInicio } from "@/lib/sesion/inicio-store";

/**
 * Contrato de pantalla heredado del donador: `Usuario`, `Contraseña`, `Entrar`.
 * A la persona no se le pide un correo; `resolveLoginEmail` compone la
 * identidad técnica con el dominio configurado (público, no secreto).
 *
 * Dos cerrojos contra doble toque: `disabled` visual y `entrandoRef` síncrono,
 * porque en teléfonos lentos el segundo toque llega antes del siguiente render.
 */
const ERROR_CONFIGURACION = "Esta aplicación no está configurada correctamente. Avisa a tu coordinación.";
const ERROR_CREDENCIALES = "No pudimos entrar con esos datos. Revísalos o pide ayuda a tu coordinación.";
const ERROR_RED = "No hay conexión con el servidor. Revisa tu señal y vuelve a intentar.";

export default function LoginPage() {
  const router = useRouter();
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);
  const entrandoRef = useRef(false);

  useEffect(() => {
    let cancelado = false;
    void (async () => {
      try {
        const { data } = await getBrowserSupabase().auth.getSession();
        if (cancelado) return;
        if (data.session) router.replace("/inicio");
      } catch {
        if (!cancelado) setError(ERROR_CONFIGURACION);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [router]);

  async function entrar() {
    if (entrandoRef.current) return;
    entrandoRef.current = true;
    setEntrando(true);
    setError(null);
    let exito = false;

    try {
      const resolved = resolveLoginEmail(usuario, process.env.NEXT_PUBLIC_AUTH_USERNAME_DOMAIN);
      if (!resolved.ok) {
        setError(usernameMessage(resolved.reason));
        return;
      }

      let authError: { message?: string; status?: number } | null = null;
      try {
        ({ error: authError } = await getBrowserSupabase().auth.signInWithPassword({
          email: resolved.email,
          password: clave,
        }));
      } catch {
        setError(ERROR_CONFIGURACION);
        return;
      }

      if (authError) {
        // Mismo mensaje para usuario inexistente y contraseña incorrecta: no
        // se enumeran cuentas. Red caída sí se distingue: la acción es otra.
        const esRed = authError.status === undefined || authError.status === 0 || /fetch/i.test(authError.message ?? "");
        setError(esRed ? ERROR_RED : ERROR_CREDENCIALES);
        return;
      }

      limpiarInicio();
      exito = true;
      router.replace("/inicio");
    } finally {
      // Tras un login correcto el botón sigue bloqueado hasta que la pantalla
      // se desmonta: un segundo toque entre el acuse y la navegación no debe
      // disparar otro inicio de sesión (hallazgo de la prueba e2e).
      if (!exito) {
        entrandoRef.current = false;
        setEntrando(false);
      }
    }
  }

  return (
    <main>
      <header className="cabecera-marca">
        <span className="logo-marca" aria-hidden="true" />
        <h1>Mi comunidad late</h1>
        <p className="pista">Almoloya del Río</p>
      </header>

      <form
        className="tarjeta"
        onSubmit={(event) => {
          event.preventDefault();
          void entrar();
        }}
      >
        {error ? (
          <div className="aviso grave" role="alert">
            {error}
          </div>
        ) : null}

        <label className="campo" htmlFor="usuario">
          <span>Usuario</span>
          <input
            id="usuario"
            name="usuario"
            type="text"
            inputMode="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={usuario}
            onChange={(event) => setUsuario(event.target.value)}
            disabled={entrando}
          />
        </label>

        <label className="campo" htmlFor="clave">
          <span>Contraseña</span>
          <input
            id="clave"
            name="clave"
            type="password"
            autoComplete="current-password"
            value={clave}
            onChange={(event) => setClave(event.target.value)}
            disabled={entrando}
          />
        </label>

        <button type="submit" className="boton" disabled={entrando || usuario.trim() === "" || clave === ""} aria-busy={entrando}>
          {entrando ? (
            <>
              <span className="indicador" aria-hidden="true" /> Entrando…
            </>
          ) : (
            "Entrar"
          )}
        </button>
      </form>

      <p className="pista nota-legal">
        Esta aplicación registra datos personales para la organización interna de Promoción y Defensa del voto. No es un
        sistema del INE.
      </p>
    </main>
  );
}
