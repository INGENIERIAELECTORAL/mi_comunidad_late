"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { StatusStrip } from "@/components/StatusStrip";
import { comprobarAcuse, syncQueue } from "@/lib/queue/browser";
import { discardDraft, listOwnerDrafts } from "@/lib/storage/idb";
import { listOwnerFotos, removeFotosDeBorrador } from "@/lib/storage/fotos-idb";
import { syncFotos } from "@/lib/fotos/browser";
import { EstadoFoto } from "@/components/EstadoFoto";
import { resumirFoto, type FotoResumen } from "@/lib/fotos/tipos";
import { describirEstado } from "@/lib/queue/texto";
import type { StoredDraft } from "@/lib/queue/types";

/**
 * Lo que hay en ESTE teléfono y qué sabe el servidor de cada cosa. Tres
 * verdades distintas, nunca mezcladas: guardada aquí · enviada sin acuse ·
 * recibida con acuse. Sin datos personales en pantalla: sólo fecha, módulo,
 * modalidad y estado.
 */
export default function PendientesPage() {
  return (
    <AuthGuard>
      <Pendientes />
    </AuthGuard>
  );
}

const RUTA_MODO = { OCR: "/captura/ocr", MANUAL_COMPLETA: "/captura/manual-completa", MANUAL_BASICA: "/captura/manual-basica" } as const;

function Pendientes() {
  const { auth } = useSesion();
  const [drafts, setDrafts] = useState<StoredDraft[] | null>(null);
  const [fotos, setFotos] = useState<FotoResumen[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [sinAlmacen, setSinAlmacen] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [lista, fotosLocales] = await Promise.all([listOwnerDrafts(auth.userId), listOwnerFotos(auth.userId).catch(() => [])]);
      setDrafts([...lista].reverse());
      setFotos(fotosLocales.map(resumirFoto));
    } catch {
      setSinAlmacen(true);
      setDrafts([]);
    }
  }, [auth.userId]);

  useEffect(() => {
    // La primera lectura va en microtarea: el efecto sólo suscribe.
    queueMicrotask(() => void cargar());
    const eventos = ["capture:stored", "capture:pending", "capture:uncertain", "capture:correction", "capture:queued", "foto:cambio"];
    const h = () => void cargar();
    for (const e of eventos) window.addEventListener(e, h);
    return () => {
      for (const e of eventos) window.removeEventListener(e, h);
    };
  }, [cargar]);

  async function sincronizar() {
    setOcupado("sync");
    setAviso(null);
    try {
      await syncQueue();
      await syncFotos(true); // acción explícita: no espera el backoff de las fotos en curso
      await cargar();
    } finally {
      setOcupado(null);
    }
  }

  async function comprobar(d: StoredDraft) {
    setOcupado(d.captura_id);
    setAviso(null);
    try {
      const r = await comprobarAcuse(d.captura_id, auth.userId);
      setAviso(
        r === "recibida"
          ? "El servidor sí tiene esta captura: quedó como recibida."
          : r === "no-recibida"
            ? "El servidor no la tiene. Quedó lista para enviarse: se enviará sola en el siguiente ciclo o ahora con «Enviar pendientes ahora», con el mismo identificador."
            : r === "indeterminada"
              ? "El servidor ya no devuelve acuses de esa fecha: no se puede saber desde aquí si la recibió. No se reenvía; avisa a tu coordinación."
            : r === "sin-payload"
              ? "Esta captura no tiene datos para enviar. Descártala y vuelve a capturar."
              : "No pudimos consultar al servidor ahora. Inténtalo cuando tengas señal.",
      );
      await cargar();
    } finally {
      setOcupado(null);
    }
  }

  async function descartar(d: StoredDraft) {
    setOcupado(d.captura_id);
    try {
      await discardDraft(d.captura_id, auth.userId);
      await removeFotosDeBorrador(d.captura_id, auth.userId); // una foto nunca viaja sin su captura
      await cargar();
    } finally {
      setOcupado(null);
    }
  }

  const activos = drafts?.filter((d) => d.status !== "GUARDADA") ?? [];
  const recibidas = drafts?.filter((d) => d.status === "GUARDADA") ?? [];
  const fotosDe = (capturaId: string) => fotos.filter((f) => f.captura_id === capturaId);
  // Fotos cuya captura ya no está en este teléfono (acuse retirado): se listan aparte para no perderlas de vista.
  const fotosSueltas = fotos.filter((f) => !drafts?.some((d) => d.captura_id === f.captura_id));

  return (
    <>
      <StatusStrip userId={auth.userId} />
      <main>
        <BarraSuperior titulo="Pendientes de este teléfono" descripcion="Lo que está aquí y lo que el servidor ya confirmó." />

        {sinAlmacen ? (
          <div className="aviso grave" role="alert">
            Este teléfono no puede guardar capturas (sin almacenamiento). Libera espacio o sal del modo privado.
          </div>
        ) : null}
        {aviso ? (
          <div className="aviso" role="status">
            {aviso}
          </div>
        ) : null}

        <button type="button" className="boton secundario" disabled={ocupado !== null} aria-busy={ocupado === "sync"} onClick={() => void sincronizar()}>
          {ocupado === "sync" ? (
            <>
              <span className="indicador" aria-hidden="true" /> Enviando pendientes…
            </>
          ) : (
            "Enviar pendientes ahora"
          )}
        </button>

        <section className="tarjeta" style={{ marginTop: 16 }}>
          <h2>En este teléfono</h2>
          {drafts === null ? (
            <p className="estado-proceso" role="status">
              <span className="indicador" aria-hidden="true" /> Leyendo este teléfono…
            </p>
          ) : activos.length === 0 ? (
            <p className="pista">No hay capturas pendientes.</p>
          ) : (
            <ul className="lista">
              {activos.map((d) => {
                const e = describirEstado(d);
                return (
                  <li key={d.captura_id}>
                    <div className="fila-pendiente">
                      <span className={`marca ${e.tono}`}>{e.titulo}</span>
                      <span className="pista">
                        {d.modulo === "PROMOCION" ? "Promoción" : "Defensa"} · {new Date(d.createdAt).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })}
                      </span>
                    </div>
                    <p className="pista">{e.detalle}</p>
                    {fotosDe(d.captura_id).map((f) => (
                      <EstadoFoto key={f.foto_id} foto={f} ownerAuthId={auth.userId} onCambio={() => void cargar()} />
                    ))}
                    <div className="acciones-fila">
                      {d.status === "INCIERTA" || d.status === "PENDIENTE" ? (
                        <button type="button" className="boton secundario" disabled={ocupado !== null} aria-busy={ocupado === d.captura_id} onClick={() => void comprobar(d)}>
                          {ocupado === d.captura_id ? "Consultando…" : "Comprobar con el servidor"}
                        </button>
                      ) : null}
                      {d.status === "REQUIERE_CORRECCION" ? (
                        <>
                          <button type="button" className="boton secundario" disabled={ocupado !== null} onClick={() => void comprobar(d)}>
                            {ocupado === d.captura_id ? "Consultando…" : "Comprobar con el servidor"}
                          </button>
                          <Link className="boton" href={RUTA_MODO[d.mode]} prefetch={false}>
                            Corregir
                          </Link>
                          <button type="button" className="boton secundario" disabled={ocupado !== null} onClick={() => void descartar(d)}>
                            Descartar
                          </button>
                        </>
                      ) : null}
                      {d.status === "BORRADOR" ? (
                        <Link className="boton secundario" href={RUTA_MODO[d.mode]} prefetch={false}>
                          Continuar
                        </Link>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="tarjeta">
          <h2>Recibidas por el servidor (últimos minutos)</h2>
          {recibidas.length === 0 ? (
            <p className="pista">Aquí aparecen las capturas con acuse. Se retiran del teléfono a los 15 minutos (o cuando termine su foto de evidencia).</p>
          ) : (
            <ul className="lista">
              {recibidas.map((d) => {
                const e = describirEstado(d);
                return (
                  <li key={d.captura_id}>
                    <div className="fila-pendiente">
                      <span className="marca ok">{e.titulo}</span>
                      <span className="pista">{d.modulo === "PROMOCION" ? "Promoción" : "Defensa"}</span>
                    </div>
                    <p className="pista">{e.detalle}</p>
                    {fotosDe(d.captura_id).map((f) => (
                      <EstadoFoto key={f.foto_id} foto={f} ownerAuthId={auth.userId} onCambio={() => void cargar()} />
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {fotosSueltas.length > 0 ? (
          <section className="tarjeta" data-testid="fotos-sueltas">
            <h2>Fotos de evidencia</h2>
            <p className="pista">Fotografías cuya captura ya salió de esta lista. Cada estado se nombra tal cual: subida no es confirmada, y confirmada no es verificada.</p>
            {fotosSueltas.map((f) => (
              <EstadoFoto key={f.foto_id} foto={f} ownerAuthId={auth.userId} onCambio={() => void cargar()} />
            ))}
          </section>
        ) : null}
      </main>
    </>
  );
}
