"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { configPublicaDisponible } from "@/lib/supabase/config";
import { cargarInicio, estadoInicioActual, limpiarInicio, suscribirInicio, type EstadoInicio } from "@/lib/sesion/inicio-store";
import { limpiarCatalogo } from "@/lib/vinculos/catalogo";
import { limpiarVersionDefensa } from "@/lib/defensa/version-store";
import { espejoBorrarUsuario } from "@/lib/storage/espejo";
import { borrarContexto } from "@/lib/captura/contexto";
import { invalidarMotorFotos } from "@/lib/fotos/browser";
import type { Inicio } from "@/lib/api/tipos";
import { Cargando } from "@/components/Cargando";
import { AvisoError } from "@/components/AvisoError";

/**
 * Dos capas, en orden:
 *   1. Sesión de Supabase Auth (JWT). Sin ella → /login.
 *   2. `captura_inicio()`: cuenta ligada, permisos vigentes, territorio y
 *      plantilla. Sin cuenta ligada (NO_AUTORIZADO) → pantalla explicativa,
 *      no un menú vacío ni un bucle de redirección.
 *
 * El JWT lo gestiona supabase-js (persistSession + autoRefreshToken). Esta
 * aplicación nunca lee ni escribe el token a mano.
 */

export type SesionAuth = { userId: string; email: string | null };

export type EstadoSesion =
  | { estado: "cargando" }
  | { estado: "sin-sesion" }
  | { estado: "listo"; auth: SesionAuth };

export function useSesionAuth(): EstadoSesion {
  const [estado, setEstado] = useState<EstadoSesion>({ estado: "cargando" });

  useEffect(() => {
    let activo = true;
    // Configuración pública ausente: AuthGuard muestra el aviso; aquí no se
    // crea el cliente ni se toca el estado.
    if (!configPublicaDisponible()) return;
    const supabase = getBrowserSupabase();
    // Último usuario visto en esta pestaña: al salir o al cambiar de cuenta se
    // retira SU espejo de sessionStorage (los borradores de IndexedDB no se tocan).
    let ultimoUserId: string | null = null;

    const leer = async () => {
      const { data } = await supabase.auth.getSession();
      if (!activo) return;
      const user = data.session?.user;
      if (!user?.id) {
        if (ultimoUserId) {
          espejoBorrarUsuario(ultimoUserId);
          borrarContexto(ultimoUserId); // destino territorial y nombre del vínculo elegidos: no sobreviven a la sesión
          invalidarMotorFotos();
        }
        ultimoUserId = null;
        setEstado({ estado: "sin-sesion" });
        return;
      }
      if (ultimoUserId && ultimoUserId !== user.id) {
        // Cambio de cuenta sin SIGNED_OUT previo: nada de la anterior debe seguir en memoria, en el espejo ni en el contexto.
        espejoBorrarUsuario(ultimoUserId);
        borrarContexto(ultimoUserId);
        invalidarMotorFotos();
        limpiarInicio();
        limpiarCatalogo();
        limpiarVersionDefensa();
      }
      ultimoUserId = user.id;
      setEstado({ estado: "listo", auth: { userId: user.id, email: user.email ?? null } });
    };

    void leer();
    const { data: sub } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_OUT") {
        limpiarInicio();
        limpiarCatalogo();
        limpiarVersionDefensa();
        if (ultimoUserId) {
          espejoBorrarUsuario(ultimoUserId);
          borrarContexto(ultimoUserId);
        }
        invalidarMotorFotos();
      }
      void leer();
    });
    return () => {
      activo = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return estado;
}

export function useInicio(): EstadoInicio {
  const [estado, setEstado] = useState<EstadoInicio>(estadoInicioActual());
  useEffect(() => suscribirInicio(setEstado), []);
  return estado;
}

// ------------------------------------------------------------------

type Contexto = { auth: SesionAuth; inicio: Inicio; recargar: () => Promise<void> };
const SesionContext = createContext<Contexto | null>(null);

export function useSesion(): Contexto {
  const ctx = useContext(SesionContext);
  if (!ctx) throw new Error("useSesion fuera de <AuthGuard>");
  return ctx;
}

const ERROR_CONFIGURACION = "Esta aplicación no está configurada correctamente. Avisa a tu coordinación.";

/**
 * Protege una pantalla. Sólo renderiza `children` cuando hay JWT y
 * `captura_inicio` respondió `ok:true`. Mientras tanto muestra qué está
 * pasando y qué se puede hacer: nunca una pantalla en blanco ni un botón mudo.
 */
export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const sesion = useSesionAuth();
  const inicio = useInicio();
  const configOk = configPublicaDisponible();

  useEffect(() => {
    if (!configOk) return;
    if (sesion.estado === "sin-sesion") router.replace("/login");
  }, [sesion.estado, router, configOk]);

  const userId = sesion.estado === "listo" ? sesion.auth.userId : null;
  useEffect(() => {
    if (userId) void cargarInicio(userId);
  }, [userId]);

  if (!configOk) {
    return (
      <main>
        <AvisoError titulo="Falta configuración" mensaje={ERROR_CONFIGURACION} />
      </main>
    );
  }

  if (sesion.estado === "cargando") return <Cargando texto="Comprobando tu sesión…" />;
  if (sesion.estado === "sin-sesion") return <Cargando texto="Te llevamos a iniciar sesión…" />;

  // Un estado que pertenezca a otro usuario (respuesta tardía ya descartada por
  // el store, o cambio de cuenta en curso) se trata como "cargando".
  if (inicio.estado === "cargando" || inicio.userId !== sesion.auth.userId) {
    return <Cargando texto="Cargando tu cuenta y permisos…" />;
  }

  if (inicio.estado === "error") {
    const e = inicio.error;
    const sinCuenta = e.codigo === "NO_AUTORIZADO";
    return (
      <main>
        <h1>Mi comunidad late</h1>
        <AvisoError
          titulo={sinCuenta ? "Tu usuario todavía no tiene cuenta activa" : "No pudimos cargar tu cuenta"}
          mensaje={
            sinCuenta
              ? "Entraste correctamente, pero tu usuario no está ligado a una cuenta activa con permisos. Pide a tu coordinación que la active y vuelve a intentar."
              : e.mensaje
          }
        />
        <div className="opciones">
          <button type="button" className="boton" onClick={() => void cargarInicio(sesion.auth.userId, true)}>
            Volver a intentar
          </button>
          <button
            type="button"
            className="boton secundario"
            onClick={async () => {
              limpiarInicio();
              await getBrowserSupabase().auth.signOut();
              router.replace("/login");
            }}
          >
            Cerrar sesión
          </button>
        </div>
      </main>
    );
  }

  return (
    <SesionContext.Provider value={{ auth: sesion.auth, inicio: inicio.datos, recargar: () => cargarInicio(sesion.auth.userId, true) }}>
      {children}
    </SesionContext.Provider>
  );
}
