"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { avisoReconocido, reconocerAviso } from "@/lib/privacidad/reconocimiento";

/**
 * Antes de la primera captura en este teléfono, la persona capturista
 * confirma que leyó el aviso de privacidad (borrador) y que informará a cada
 * persona. Se recuerda por usuario y por teléfono, sin datos personales.
 */
export function useAvisoReconocido(userId: string): { reconocido: boolean; cargado: boolean; marcar: () => void } {
  const [reconocido, setReconocido] = useState(false);
  const [cargado, setCargado] = useState(false);
  useEffect(() => {
    // localStorage sólo existe en el navegador: se lee tras montar.
    queueMicrotask(() => {
      setReconocido(avisoReconocido(userId));
      setCargado(true);
    });
  }, [userId]);
  const marcar = useCallback(() => {
    reconocerAviso(userId);
    setReconocido(true);
  }, [userId]);
  return { reconocido, cargado, marcar };
}

export function ReconocimientoAviso({ userId, onReconocido }: { userId: string; onReconocido: () => void }) {
  const [leido, setLeido] = useState(false);
  void userId;
  return (
    <section className="tarjeta aviso-privacidad" data-testid="reconocimiento-aviso">
      <h2>Antes de capturar</h2>
      <p>
        Esta aplicación recaba datos personales de las personas que registras (nombre, clave de elector, sección y, si lo autorizan, la fotografía de su credencial) y los envía a los servidores del proyecto. También puede guardar borradores temporales en este teléfono. Debes informarlo a cada persona antes de capturarla.
      </p>
      <p className="pista">
        El aviso de privacidad es un <strong>borrador sujeto a revisión jurídica</strong>: no define responsable del tratamiento ni plazos de conservación. <Link href="/privacidad" prefetch={false}>Leer el aviso</Link>.
      </p>
      <label className="casilla">
        <input type="checkbox" checked={leido} onChange={(e) => setLeido(e.target.checked)} data-testid="leido-aviso" />
        <span>Leí el aviso y lo informaré a cada persona antes de registrarla.</span>
      </label>
      <button type="button" className="boton" disabled={!leido} onClick={onReconocido} data-testid="aceptar-aviso">
        Continuar a la captura
      </button>
    </section>
  );
}
