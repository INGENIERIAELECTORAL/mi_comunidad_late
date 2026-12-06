"use client";

import { useState } from "react";
import { describirFoto, describirVerificacion } from "@/lib/fotos/texto";
import { comprobarFotoConAcuse, reintentarFoto } from "@/lib/fotos/browser";
import type { FotoResumen } from "@/lib/fotos/tipos";

/**
 * Fila de estado de UNA fotografía de evidencia. Cuatro verdades separadas:
 * guardada en el teléfono · subida a Storage · confirmada por el servidor ·
 * verificada (sólo si el acuse lo dice). Sin bytes, sin ruta, sin datos de la
 * persona.
 */
export function EstadoFoto({ foto, ownerAuthId, onCambio }: { foto: FotoResumen; ownerAuthId: string; onCambio: () => void }) {
  const e = describirFoto(foto);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  async function reintentar() {
    setOcupado(true);
    setAviso(null);
    try {
      const ok = await reintentarFoto(foto.foto_id, ownerAuthId);
      setAviso(ok ? "Se volverá a intentar con el mismo identificador." : "No se pudo reintentar: la foto ya no tiene bytes en este teléfono.");
      onCambio();
    } finally {
      setOcupado(false);
    }
  }

  async function comprobar() {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await comprobarFotoConAcuse(foto.foto_id, ownerAuthId);
      if (r.kind === "ACTUALIZADA") {
        setAviso(
          foto.modulo === "DEFENSA"
            ? `El acuse de Defensa dice: foto ${r.estadoServidor.toLowerCase()}. La verificación de contenido no se expone para Defensa.`
            : `El acuse dice: ${r.estadoServidor.toLowerCase()} · ${r.verificacion === "VERIFICADO" ? "contenido verificado por el sistema interno" : r.verificacion === "PENDIENTE" ? "verificación de contenido pendiente" : "sin dato de verificación"}.`,
        );
      } else if (r.kind === "SIN_DATO") setAviso(r.motivo);
      else setAviso(r.mensaje);
      onCambio();
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="foto-estado" data-testid={`foto-${foto.foto_id}`} data-estado={foto.estado}>
      <div className="fila-pendiente">
        <span className={`marca ${e.tono}`}>{e.titulo}</span>
        <span className="pista">{foto.tipo === "INE_FRENTE" ? "Frente de credencial" : foto.tipo === "INE_REVERSO" ? "Reverso de credencial" : "Otra"}</span>
      </div>
      <p className="pista">{e.detalle}</p>
      {foto.estado === "CONFIRMADA" ? <p className="pista" data-testid="verificacion-foto">{describirVerificacion(foto)}</p> : null}
      {aviso ? (
        <div className="aviso" role="status">
          {aviso}
        </div>
      ) : null}
      <div className="acciones-fila">
        {foto.estado === "REQUIERE_ATENCION" ? (
          <button type="button" className="boton secundario" disabled={ocupado} onClick={() => void reintentar()}>
            Reintentar foto
          </button>
        ) : null}
        {foto.estado === "CONFIRMADA" || foto.estado === "SUBIDA" || foto.estado === "SUBIDA_INCIERTA" ? (
          <button type="button" className="boton secundario" disabled={ocupado} aria-busy={ocupado} onClick={() => void comprobar()}>
            {ocupado ? "Consultando…" : "Comprobar foto con el acuse"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
