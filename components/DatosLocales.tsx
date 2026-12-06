"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { listOwnerDrafts, purgeOwnerData, purgeStoredReceipts } from "@/lib/storage/idb";
import { listOwnerFotos, purgeFotosFinales, purgeFotosOwner, capturaConFotoEnCurso } from "@/lib/storage/fotos-idb";
import { espejoBorrarUsuario } from "@/lib/storage/espejo";
import { ESTADOS_FINALES_FOTO } from "@/lib/fotos/tipos";

/**
 * Lo que este teléfono guarda de la cuenta y cómo retirarlo. Dos acciones
 * distintas y así nombradas:
 *   · retirar lo que YA tiene acuse/confirmación (seguro, sin pérdida);
 *   · destruir TODO, incluidas capturas y fotos aún no recibidas (requiere
 *     confirmación explícita y dice cuántas se perderían).
 * Cerrar sesión NO hace ninguna de las dos.
 */
type Conteo = { borradores: number; pendientes: number; inciertas: number; correccion: number; acuses: number; fotosEnCurso: number; fotosFinales: number; fotosConBytes: number };

export function DatosLocales({ userId }: { userId: string }) {
  const [c, setC] = useState<Conteo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const contar = useCallback(async () => {
    try {
      const [drafts, fotos] = await Promise.all([listOwnerDrafts(userId), listOwnerFotos(userId)]);
      setC({
        borradores: drafts.filter((d) => d.status === "BORRADOR").length,
        pendientes: drafts.filter((d) => d.status === "PENDIENTE" || d.status === "SINCRONIZANDO").length,
        inciertas: drafts.filter((d) => d.status === "INCIERTA").length,
        correccion: drafts.filter((d) => d.status === "REQUIERE_CORRECCION").length,
        acuses: drafts.filter((d) => d.status === "GUARDADA").length,
        fotosEnCurso: fotos.filter((f) => !ESTADOS_FINALES_FOTO.has(f.estado)).length,
        fotosFinales: fotos.filter((f) => ESTADOS_FINALES_FOTO.has(f.estado)).length,
        fotosConBytes: fotos.filter((f) => f.blob !== undefined).length,
      });
    } catch {
      setC(null);
      setAviso("Este teléfono no permite leer su almacenamiento.");
    }
  }, [userId]);

  useEffect(() => {
    queueMicrotask(() => void contar());
    const h = () => void contar();
    for (const e of ["capture:stored", "capture:pending", "capture:uncertain", "capture:correction", "capture:queued", "foto:cambio"]) window.addEventListener(e, h);
    return () => {
      for (const e of ["capture:stored", "capture:pending", "capture:uncertain", "capture:correction", "capture:queued", "foto:cambio"]) window.removeEventListener(e, h);
    };
  }, [contar]);

  async function retirarSeguro() {
    setOcupado(true);
    setAviso(null);
    try {
      // Acuses sin foto en curso + registros finales de fotos. Nada que el servidor no tenga ya.
      const fotos = await purgeFotosFinales(userId);
      const retirados = await purgeStoredReceipts(userId, (id) => capturaConFotoEnCurso(id, userId));
      setAviso(`Se retiraron ${retirados} acuses y ${fotos} registros de fotos ya confirmadas o rechazadas. Nada pendiente se tocó.`);
      await contar();
    } finally {
      setOcupado(false);
    }
  }

  async function destruirTodo() {
    setOcupado(true);
    setAviso(null);
    try {
      const n = await purgeOwnerData(userId);
      const f = await purgeFotosOwner(userId);
      espejoBorrarUsuario(userId);
      setConfirmando(false);
      setAviso(`Se borraron ${n} capturas y ${f} fotos de este teléfono. Lo que no tenía acuse ya no se puede enviar.`);
      await contar();
    } finally {
      setOcupado(false);
    }
  }

  const sinSincronizar = c ? c.borradores + c.pendientes + c.inciertas + c.correccion + c.fotosConBytes : 0;

  return (
    <section className="tarjeta" data-testid="datos-locales">
      <h2>Datos de esta cuenta en este teléfono</h2>
      <p className="pista">
        Borradores y pendientes viven en el almacenamiento del navegador, separados por cuenta. Cerrar sesión no los borra: quedan protegidos y se envían cuando vuelvas a entrar con la misma cuenta. Política completa: <Link href="/privacidad#datos-locales" prefetch={false}>aviso de privacidad</Link>.
      </p>
      {c ? (
        <dl className="lista-datos">
          <div>
            <dt>Borradores sin guardar para envío</dt>
            <dd>{c.borradores}</dd>
          </div>
          <div>
            <dt>Capturas pendientes de enviar</dt>
            <dd>{c.pendientes}</dd>
          </div>
          <div>
            <dt>Enviadas sin confirmación</dt>
            <dd>{c.inciertas}</dd>
          </div>
          <div>
            <dt>Que necesitan corrección</dt>
            <dd>{c.correccion}</dd>
          </div>
          <div>
            <dt>Acuses recientes (sin datos personales)</dt>
            <dd>{c.acuses}</dd>
          </div>
          <div>
            <dt>Fotos de evidencia en curso / con bytes aquí</dt>
            <dd>
              {c.fotosEnCurso} / {c.fotosConBytes}
            </dd>
          </div>
          <div>
            <dt>Fotos ya confirmadas o rechazadas (sólo registro)</dt>
            <dd>{c.fotosFinales}</dd>
          </div>
        </dl>
      ) : (
        <p className="pista">Leyendo este teléfono…</p>
      )}
      {aviso ? (
        <div className="aviso" role="status">
          {aviso}
        </div>
      ) : null}
      <div className="acciones-fila">
        <button type="button" className="boton secundario" disabled={ocupado} onClick={() => void retirarSeguro()} data-testid="retirar-seguro">
          Retirar lo que ya tiene acuse
        </button>
        {!confirmando ? (
          <button type="button" className="boton secundario" disabled={ocupado} onClick={() => setConfirmando(true)} data-testid="destruir-todo">
            Borrar todo lo de esta cuenta…
          </button>
        ) : null}
      </div>
      {confirmando ? (
        <div className="aviso grave" role="alertdialog" data-testid="confirmar-destruir">
          <strong>Esto destruye datos que el servidor no tiene.</strong>
          <p style={{ margin: "6px 0 0" }}>
            {sinSincronizar > 0 ? `Se perderían ${sinSincronizar} elementos sin acuse (capturas o fotos). ` : "No hay nada sin acuse. "}
            Esta acción no se puede deshacer.
          </p>
          <div className="opciones">
            <button type="button" className="boton" disabled={ocupado} onClick={() => void destruirTodo()} data-testid="confirmar-destruir-si">
              Sí, borrar todo
            </button>
            <button type="button" className="boton secundario" disabled={ocupado} onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
