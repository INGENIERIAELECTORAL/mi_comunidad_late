"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { Campo } from "@/components/Campo";
import { puertoSupabase } from "@/lib/api/transporte";
import { newCaptureId } from "@/lib/domain/capture-id";
import { permisoCubreAlmoloya } from "@/lib/territorio/almoloya";
import { catalogoActual, guardar, OperacionDescartadaError, refrescar, suscribirCatalogo, type EstadoCatalogo } from "@/lib/vinculos/catalogo";
import { ErrorApi } from "@/lib/api/errores";

export default function VinculosPage() {
  return (
    <AuthGuard>
      <Vinculos />
    </AuthGuard>
  );
}

function Vinculos() {
  const { auth, inicio } = useSesion();
  const puedeEscribir = inicio.permisos.some((p) => p.accion === "CAPTURAR" && permisoCubreAlmoloya(p));

  const [catalogo, setCatalogo] = useState<EstadoCatalogo>(catalogoActual());
  const [cargando, setCargando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");
  const ocupadoRef = useRef(false);

  // Alta
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoTel, setNuevoTel] = useState("");
  const [erroresAlta, setErroresAlta] = useState<{ nombre?: string; telefono?: string }>({});
  const idAltaRef = useRef<string | null>(null);

  useEffect(() => suscribirCatalogo(setCatalogo), []);

  const ejecutar = useCallback(async (etiqueta: string, fn: () => Promise<void>) => {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true;
    setCargando(etiqueta);
    setError(null);
    setAviso(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof OperacionDescartadaError) return;
      setError(e instanceof ErrorApi ? e.mensaje : "Ocurrió un error. Vuelve a intentar.");
    } finally {
      ocupadoRef.current = false;
      setCargando(null);
    }
  }, []);

  const recargar = useCallback(
    (force = false) =>
      ejecutar("Cargando promotores…", async () => {
        await refrescar(puertoSupabase, auth.userId, force);
      }),
    [auth.userId, ejecutar],
  );

  useEffect(() => {
    queueMicrotask(() => void recargar(false));
  }, [recargar]);

  const alta = () =>
    ejecutar("Guardando promotor…", async () => {
      idAltaRef.current ??= newCaptureId(); // mismo UUID hasta confirmar: un reintento no duplica
      const r = await guardar(puertoSupabase, auth.userId, { id: idAltaRef.current, nombre: nuevoNombre, telefono: nuevoTel });
      if (!r.ok) {
        if ("errores" in r) setErroresAlta(r.errores);
        else if ("conflicto" in r) setError(r.mensaje);
        else if ("descartada" in r) setError("La sesión cambió mientras se guardaba. Vuelve a intentar.");
        else setError(r.error.mensaje);
        return;
      }
      idAltaRef.current = null;
      setErroresAlta({});
      setNuevoNombre("");
      setNuevoTel("");
      setAviso(r.cambio === "SIN_CAMBIOS" ? "El servidor ya había registrado el alta." : "Promotor dado de alta.");
    });

  const q = filtro.trim().toLocaleUpperCase("es-MX");
  const promotores = catalogo.userId === auth.userId ? catalogo.vinculos : [];
  const visibles = promotores
    .filter((v) => v.nombre.toLocaleUpperCase("es-MX").includes(q))
    .sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre));

  return (
    <main>
      <BarraSuperior titulo="Promotores" />

      {!puedeEscribir ? <AvisoError titulo="Sólo consulta" mensaje="Tu cuenta requiere permiso de captura para dar de alta promotores." /> : null}
      {error ? <AvisoError titulo="No se pudo completar" mensaje={error} /> : null}
      {aviso ? (
        <div className="aviso bien" role="status">
          {aviso}
        </div>
      ) : null}
      {cargando ? (
        <p className="estado-proceso" role="status" aria-live="polite">
          <span className="indicador" aria-hidden="true" /> {cargando}
        </p>
      ) : null}

      {puedeEscribir ? (
        <section className="tarjeta" data-testid="alta-vinculo">
          <h2>Nuevo promotor</h2>
          <Campo name="nuevo_nombre" etiqueta="Nombre completo" pista="sólo letras" valor={nuevoNombre} error={erroresAlta.nombre} onChange={(v) => { setNuevoNombre(v); setErroresAlta((e) => ({ ...e, nombre: undefined })); }} />
          <Campo name="nuevo_tel" etiqueta="Teléfono" pista="obligatorio, 10 dígitos" tipo="telefono" autoComplete="tel" valor={nuevoTel} error={erroresAlta.telefono} onChange={(v) => { setNuevoTel(v); setErroresAlta((e) => ({ ...e, telefono: undefined })); }} />
          <button type="button" className="boton" disabled={cargando !== null || nuevoNombre.trim() === "" || nuevoTel.trim() === ""} aria-busy={cargando === "Guardando promotor…"} onClick={() => void alta()}>
            {cargando === "Guardando promotor…" ? "Guardando…" : "Guardar promotor"}
          </button>
        </section>
      ) : null}

      <section className="tarjeta">
        <Campo name="filtro" etiqueta="Buscar promotor" pista="por nombre" valor={filtro} onChange={setFiltro} />

        {catalogo.cargadoEn === null && cargando ? null : visibles.length === 0 ? (
          <p className="pista">{promotores.length === 0 ? "Todavía no tienes promotores." : "Ningún promotor coincide."}</p>
        ) : (
          <ul className="lista" data-testid="lista-vinculos">
            {visibles.map((v) => (
              <li key={v.id} className="fila-pendiente">
                <strong>{v.nombre}</strong>
                {v.activo ? null : <span className="marca corte">No disponible</span>}
              </li>
            ))}
          </ul>
        )}

        <button type="button" className="boton secundario" disabled={cargando !== null} onClick={() => void recargar(true)}>
          Actualizar lista
        </button>
      </section>
    </main>
  );
}
