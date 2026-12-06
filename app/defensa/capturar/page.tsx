"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { Campo } from "@/components/Campo";
import { Cargando } from "@/components/Cargando";
import { zonaDetalle as rpcZonaDetalle } from "@/lib/api/defensa";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import { cargarVersionDefensa } from "@/lib/defensa/version-store";
import { contextoDesdeObjetivo, leerPistaDefensa, mensajeObjetivo, verificarObjetivo, type ObjetivoVerificado } from "@/lib/defensa/preseleccion";
import { guardarContexto, leerContexto } from "@/lib/captura/contexto";
import { opcionesTerritorioDefensa } from "@/lib/permisos/ambito-defensa";
import { newCaptureId } from "@/lib/domain/capture-id";
import { catalogoActual, guardar as guardarVinculo, OperacionDescartadaError, refrescar, suscribirCatalogo, type EstadoCatalogo, type Vinculo } from "@/lib/vinculos/catalogo";

/**
 * Último paso antes de capturar en Defensa: verificar el objetivo (zona o
 * casilla, rol, calidad, versión) contra el servidor y elegir el vínculo.
 * El contexto se guarda en sessionStorage y, desde el primer cambio en la
 * captura, en IndexedDB con el borrador.
 */
export default function CapturarDefensaPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<Cargando texto="Preparando la pantalla…" />}>
        <Selector />
      </Suspense>
    </AuthGuard>
  );
}

function Selector() {
  const { auth, inicio } = useSesion();
  const router = useRouter();
  const params = useSearchParams();
  const pista = useMemo(() => leerPistaDefensa(params), [params]);
  const puedeCapturar = !opcionesTerritorioDefensa(inicio).soloConsulta;

  const previo = useMemo(() => {
    const c = leerContexto(auth.userId);
    return c && c.modulo === "DEFENSA" && c.rol === "RG" && c.cuenta_id === inicio.cuenta.cuenta_id ? c : null;
  }, [auth.userId, inicio.cuenta.cuenta_id]);

  // Clave de la pista: cambia si cambia zona, rol, calidad, casilla o versión.
  // El objetivo verificado guarda la clave con la que se verificó: si no
  // coincide con la pista actual, NO se puede continuar hacia OCR.
  const clavePista = pista ? `${pista.zona}|${pista.rol}|${pista.calidad}|${pista.casilla ?? ""}|${pista.version ?? ""}` : null;
  const [verificado, setVerificado] = useState<{ clave: string; objetivo: ObjetivoVerificado } | null>(null);
  const objetivo = verificado && verificado.clave === clavePista ? verificado.objetivo : null;
  const [catalogo, setCatalogo] = useState<EstadoCatalogo>(catalogoActual());
  const [cargando, setCargando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorVinculos, setErrorVinculos] = useState<string | null>(null);
  const ocupadoRef = useRef(false);
  const verificacionRef = useRef(0);

  useEffect(() => suscribirCatalogo(setCatalogo), []);

  const ejecutar = useCallback(async (etiqueta: string, fn: () => Promise<void>) => {
    if (ocupadoRef.current) return;
    ocupadoRef.current = true;
    setCargando(etiqueta);
    setError(null);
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

  /** Consulta el catálogo de vínculos; un fallo se muestra y se puede reintentar sin perder el objetivo. */
  const cargarVinculos = useCallback(
    async (force: boolean) => {
      setErrorVinculos(null);
      try {
        await refrescar(puertoSupabase, auth.userId, force);
      } catch (e) {
        if (e instanceof OperacionDescartadaError) return;
        setErrorVinculos(e instanceof ErrorApi ? e.mensaje : "No se pudieron consultar tus promotores.");
      }
    },
    [auth.userId],
  );

  // Verificación del objetivo: se repite cada vez que cambia la pista (no sólo
  // al montar). Cada verificación lleva su número; una respuesta tardía de una
  // pista anterior se descarta y nunca pinta ni habilita la continuación.
  useEffect(() => {
    if (!puedeCapturar || !pista || !clavePista) return;
    const mia = ++verificacionRef.current;
    const clave = clavePista;
    queueMicrotask(() => {
      setCargando("Verificando la zona y la versión…");
      setError(null);
      void (async () => {
        try {
          const [detalle, version] = await Promise.all([rpcZonaDetalle(puertoSupabase, { p_cuenta_id: inicio.cuenta.cuenta_id, p_zona_uid: pista.zona }), cargarVersionDefensa(puertoSupabase, auth.userId, 0)]);
          if (mia !== verificacionRef.current) return;
          const r = verificarObjetivo(pista, detalle, version, inicio.permisos);
          if (!r.ok) {
            setError(mensajeObjetivo(r.motivo));
            return;
          }
          setVerificado({ clave, objetivo: r.objetivo });
          await cargarVinculos(false);
        } catch (e) {
          if (mia !== verificacionRef.current) return;
          setError(e instanceof ErrorApi ? e.mensaje : "No se pudo verificar el objetivo. Vuelve a intentar.");
        } finally {
          if (mia === verificacionRef.current) setCargando(null);
        }
      })();
    });
  }, [auth.userId, cargarVinculos, clavePista, inicio.cuenta.cuenta_id, inicio.permisos, pista, puedeCapturar]);

  // Alta rápida de vínculo (mismo contrato que /vinculos)
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoTel, setNuevoTel] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [erroresVinculo, setErroresVinculo] = useState<{ nombre?: string; telefono?: string }>({});
  const idAltaRef = useRef<string | null>(null);
  const crearVinculo = () =>
    ejecutar("Guardando promotor…", async () => {
      idAltaRef.current ??= newCaptureId();
      const r = await guardarVinculo(puertoSupabase, auth.userId, { id: idAltaRef.current, nombre: nuevoNombre, telefono: nuevoTel });
      if (!r.ok) {
        if ("errores" in r) setErroresVinculo(r.errores);
        else if ("conflicto" in r) setError(r.mensaje);
        else if ("descartada" in r) setError("La sesión cambió mientras se guardaba. Vuelve a intentar.");
        else setError(r.error.mensaje);
        return;
      }
      idAltaRef.current = null;
      setErroresVinculo({});
      setNuevoNombre("");
      setNuevoTel("");
      setBusqueda("");
    });

  const elegirVinculo = (v: Vinculo) => {
    if (!objetivo || cargando !== null) return; // sin objetivo verificado para ESTA pista no se continúa
    const contexto = contextoDesdeObjetivo(objetivo, inicio.cuenta.cuenta_id, { id: v.id, version: v.version, nombre: v.nombre });
    if (!guardarContexto(auth.userId, contexto)) {
      setError("Este navegador no permite guardar la selección. Sal del modo privado o usa otro navegador.");
      return;
    }
    router.push("/captura/ocr");
  };

  if (!puedeCapturar) {
    return (
      <main>
        <BarraSuperior titulo="Capturar en Defensa" volverA="/defensa" />
        <AvisoError titulo="Sin permiso de captura" mensaje="Tu cuenta sólo puede consultar en Defensa." />
      </main>
    );
  }

  const activos = catalogo.userId === auth.userId ? catalogo.vinculos.filter((v) => v.activo) : [];
  const filtro = busqueda.trim().toLocaleUpperCase("es-MX");
  const coincidencias = activos.filter((v) => v.nombre.toLocaleUpperCase("es-MX").includes(filtro));

  return (
    <main>
      <BarraSuperior titulo="Capturar en Defensa" volverA="/defensa/zonas" descripcion="Confirma el objetivo y elige el promotor." />

      {!pista ? (
        <>
          {previo ? (
            <div className="aviso bien">
              <strong>Última selección:</strong> {previo.rol} {previo.calidad.toLowerCase()} · {previo.etiqueta} · {previo.vinculo.nombre}
              <div className="opciones">
                <Link className="boton" href={`/defensa/capturar?zona=${previo.zona_uid}&rol=RG&calidad=${previo.calidad}&version=${previo.org_version_id}`} prefetch={false}>
                  Seguir capturando ahí
                </Link>
              </div>
            </div>
          ) : null}
          <AvisoError titulo="Falta el objetivo" mensaje="Elige un puesto en la lista de zonas." />
          <Link className="boton" href="/defensa/zonas" prefetch={false}>
            Ir a zonas
          </Link>
        </>
      ) : null}

      {error ? (
        <>
          <AvisoError titulo="No se pudo continuar" mensaje={error} />
          <Link className="boton secundario" href={`/defensa/zona?uid=${pista?.zona ?? ""}`} prefetch={false}>
            Volver a la zona
          </Link>
        </>
      ) : null}
      {cargando ? (
        <p className="estado-proceso" role="status" aria-live="polite">
          <span className="indicador" aria-hidden="true" /> {cargando}
        </p>
      ) : null}

      {objetivo ? (
        <>
          <section className="tarjeta" data-testid="objetivo-defensa">
            <h2>Objetivo verificado</h2>
            <dl className="lista-datos">
              <div>
                <dt>Rol</dt>
                <dd>{objetivo.rol === "RG" ? "Representante general (RG)" : "Representante de casilla (RC)"}</dd>
              </div>
              <div>
                <dt>Calidad</dt>
                <dd>{objetivo.calidad === "TITULAR" ? "Titular" : "Suplente"}</dd>
              </div>
              <div>
                <dt>Dónde</dt>
                <dd>{objetivo.etiqueta}</dd>
              </div>
            </dl>
            <p className="pista">Lo que captures será una recepción con candidatura provisional; la asignación la decide el servidor y no es una acreditación ante el INE.</p>
          </section>

          <section className="tarjeta" data-testid="vinculos-defensa">
            <h2>Promotor</h2>
            {errorVinculos ? (
              <div className="aviso grave" data-testid="error-vinculos">
                <strong>No se pudieron consultar tus promotores.</strong> {errorVinculos}
                <div className="opciones">
                  <button type="button" className="boton secundario" disabled={cargando !== null} onClick={() => void cargarVinculos(true)}>
                    Reintentar promotores
                  </button>
                </div>
              </div>
            ) : null}
            {activos.length > 0 ? <Campo name="buscar_promotor_defensa" etiqueta="Buscar promotor" pista="por nombre" valor={busqueda} onChange={setBusqueda} /> : null}
            {coincidencias.length > 0 ? (
              <ul className="lista">
                {coincidencias.map((v) => (
                  <li key={v.id}>
                    <button type="button" className="boton secundario" disabled={cargando !== null} onClick={() => elegirVinculo(v)}>
                      {v.nombre}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pista">{activos.length > 0 ? "Ningún promotor coincide." : errorVinculos ? "El catálogo de promotores está pendiente." : catalogo.cargadoEn === null ? "Cargando promotores…" : "Da de alta tu primer promotor."}</p>
            )}
            <h2>Nuevo promotor</h2>
            <Campo name="nuevo_nombre" etiqueta="Nombre completo" pista="sólo letras" valor={nuevoNombre} error={erroresVinculo.nombre} onChange={(v) => { setNuevoNombre(v); setErroresVinculo((e) => ({ ...e, nombre: undefined })); }} />
            <Campo name="nuevo_tel" etiqueta="Teléfono" pista="obligatorio, 10 dígitos" tipo="telefono" autoComplete="tel" valor={nuevoTel} error={erroresVinculo.telefono} onChange={(v) => { setNuevoTel(v); setErroresVinculo((e) => ({ ...e, telefono: undefined })); }} />
            <button type="button" className="boton" disabled={cargando !== null || nuevoNombre.trim() === "" || nuevoTel.trim() === ""} onClick={() => void crearVinculo()}>
              Guardar promotor
            </button>
          </section>
        </>
      ) : null}
    </main>
  );
}
