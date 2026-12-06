"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { limpiarInicio } from "@/lib/sesion/inicio-store";
import { limpiarCatalogo } from "@/lib/vinculos/catalogo";
import { limpiarVersionDefensa } from "@/lib/defensa/version-store";
import { espejoBorrarUsuario } from "@/lib/storage/espejo";
import { borrarContexto } from "@/lib/captura/contexto";
import { invalidarMotorFotos } from "@/lib/fotos/browser";
import { listOwnerDrafts } from "@/lib/storage/idb";
import { listOwnerFotos } from "@/lib/storage/fotos-idb";
import { ESTADOS_FINALES_FOTO } from "@/lib/fotos/tipos";

/**
 * Cierra la sesión de Supabase Auth y olvida lo que vive en memoria
 * (`captura_inicio`, catálogo de vínculos, versión de Defensa), el espejo
 * síncrono del usuario y su contexto elegido (`ldp:contexto:<usuario>`) en
 * sessionStorage.
 *
 * Los borradores, pendientes y fotos de IndexedDB NO se borran: son trabajo
 * aún no recibido por el servidor, quedan aislados por cuenta y se envían
 * cuando la misma cuenta vuelva a entrar. Si hay pendientes, se dice antes de
 * salir (proteger el acceso ≠ destruir datos).
 */
export function LogoutButton({ userId }: { userId?: string }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [pendientes, setPendientes] = useState<number | null>(null);

  async function contarPendientes(): Promise<number> {
    if (!userId) return 0;
    try {
      const [drafts, fotos] = await Promise.all([listOwnerDrafts(userId), listOwnerFotos(userId).catch(() => [])]);
      return drafts.filter((d) => d.status !== "GUARDADA").length + fotos.filter((f) => !ESTADOS_FINALES_FOTO.has(f.estado)).length;
    } catch {
      return 0;
    }
  }

  async function salir() {
    setOcupado(true);
    try {
      limpiarInicio();
      limpiarCatalogo();
      limpiarVersionDefensa();
      if (userId) {
        espejoBorrarUsuario(userId);
        borrarContexto(userId); // sessionStorage: destino y vínculo elegidos. IndexedDB (borradores, fotos, pendientes) NO se toca.
      }
      invalidarMotorFotos(); // una subida/confirmación en vuelo de esta cuenta ya no escribe nada
      await getBrowserSupabase().auth.signOut();
      router.replace("/login");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div>
      {pendientes !== null && pendientes > 0 ? (
        <div className="aviso" role="status" data-testid="aviso-salir-pendientes">
          Tienes {pendientes} {pendientes === 1 ? "elemento" : "elementos"} sin acuse del servidor (capturas o fotos). No se borran al salir: quedan protegidos en este teléfono y se enviarán cuando vuelvas a entrar con esta misma cuenta.
          <div className="opciones">
            <button type="button" className="boton" disabled={ocupado} onClick={() => void salir()} data-testid="salir-de-todos-modos">
              Salir de todos modos
            </button>
            <button type="button" className="boton secundario" disabled={ocupado} onClick={() => setPendientes(null)}>
              Quedarme
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="boton secundario"
          disabled={ocupado}
          aria-busy={ocupado}
          onClick={async () => {
            const n = await contarPendientes();
            if (n > 0) {
              setPendientes(n);
              return;
            }
            await salir();
          }}
        >
          {ocupado ? "Cerrando sesión…" : "Cerrar sesión"}
        </button>
      )}
    </div>
  );
}
