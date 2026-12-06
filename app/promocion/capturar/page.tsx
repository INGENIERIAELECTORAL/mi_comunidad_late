"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { Campo } from "@/components/Campo";
import { Cargando } from "@/components/Cargando";
import { SelectorSeccion, type SeccionElegida } from "@/components/SelectorSeccion";
import { MapaPosiciones } from "@/components/MapaPosiciones";
import { catalogoTerritorial, seccionEstadoPromocion } from "@/lib/api/public";
import { leerPista, mensajePreseleccion, verificarPreseleccion } from "@/lib/promocion/preseleccion";
import { clavePosicion, estadoCoincide, familiaresDelPuesto, leerClavePosicion, limitesPosicion } from "@/lib/promocion/posiciones";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import type { PosicionPromocion, SeccionEstadoPromocion } from "@/lib/api/tipos";
import { guardarContexto, leerContexto, nombrePosicion, problemasDeVigencia, type ContextoPromocion } from "@/lib/captura/contexto";
import { tieneAmbitoPromocion } from "@/lib/permisos/ambito-promocion";
import { ALMOLOYA, numeroSeccion } from "@/lib/territorio/almoloya";
import { newCaptureId } from "@/lib/domain/capture-id";
import { catalogoActual, guardar as guardarVinculo, OperacionDescartadaError, refrescar, suscribirCatalogo, type EstadoCatalogo, type Vinculo } from "@/lib/vinculos/catalogo";
import { estadoPosicion } from "@/lib/schemas/promocion";

export default function CapturarPromocionPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<Cargando texto="Preparando la pantalla…" />}>
        <Selector />
      </Suspense>
    </AuthGuard>
  );
}

type Paso = "verificando" | "seccion" | "vinculo" | "posicion";

function Selector() {
  const { auth, inicio } = useSesion();
  const router = useRouter();
  const params = useSearchParams();
  const puedeCapturar = tieneAmbitoPromocion(inicio, "CAPTURAR");
  const promocion = inicio.promocion;
  const contrato = promocion.contrato_version;
  const plantilla = promocion.plantilla_activa;
  const versionId = inicio.territorio.activa?.version_id;
  const configurada = promocion.modelo === "ALMOLOYA_V1" && contrato === "PROMOCION-ALMOLOYA-1" && plantilla !== null && versionId !== undefined;

  const previo = useMemo(() => {
    const c = leerContexto(auth.userId);
    return c?.modulo === "PROMOCION" && problemasDeVigencia(c, inicio).length === 0 ? c : null;
  }, [auth.userId, inicio]);

  // La URL es una pista; la sección se verifica contra el catálogo autorizado.
  const pista = useMemo(() => leerPista(params), [params]);
  const clavePre = params.get("posicion");
  const [posicionPre, setPosicionPre] = useState<string | null>(null);
  const [paso, setPaso] = useState<Paso>(pista ? "verificando" : "seccion");
  const [seccion, setSeccion] = useState<SeccionElegida | null>(null);
  const [catalogo, setCatalogo] = useState<EstadoCatalogo>(catalogoActual());
  const [vinculo, setVinculo] = useState<Vinculo | null>(null);
  const [filtro, setFiltro] = useState("");
  const [estado, setEstado] = useState<SeccionEstadoPromocion | null>(null);
  const [cargando, setCargando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ocupadoRef = useRef(false);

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

  const abrirPromotores = useCallback(async (s: SeccionElegida, clave: string | null = null) => {
    setSeccion(s);
    setPosicionPre(clave);
    setVinculo(null);
    setEstado(null);
    setPaso("vinculo");
    await refrescar(puertoSupabase, auth.userId);
  }, [auth.userId]);

  useEffect(() => {
    if (!pista || !puedeCapturar || !configurada) return;
    queueMicrotask(() => void ejecutar("Verificando la sección…", async () => {
      const catalogo = await catalogoTerritorial(puertoSupabase, {
        p_modulo: "PROMOCION",
        p_version_id: versionId,
        p_municipio_clave: ALMOLOYA.municipio,
        p_distrito_local: ALMOLOYA.distritoLocal,
      }).catch((e: unknown) => {
        setPaso("seccion");
        throw e;
      });
      const resultado = verificarPreseleccion(pista, inicio, {
        municipio: catalogo.municipio_clave,
        distrito: catalogo.distrito_local,
        versionId: catalogo.version_id,
        secciones: catalogo.secciones,
      });
      if (!resultado.ok) {
        setPaso("seccion");
        setError(mensajePreseleccion(resultado.motivo));
        return;
      }
      await abrirPromotores(resultado.seccion, clavePre);
    }));
  }, [abrirPromotores, clavePre, configurada, ejecutar, inicio, pista, puedeCapturar, versionId]);

  const refrescarPromotores = () => ejecutar("Cargando promotores…", async () => {
    await refrescar(puertoSupabase, auth.userId);
  });

  async function consultarOcupacion(s: SeccionElegida) {
    if (plantilla === null) return;
    const respuesta = await seccionEstadoPromocion(puertoSupabase, s.fila[0]);
    if (!estadoCoincide(respuesta, { id: s.fila[0], numero: s.fila[1], version: s.versionId, municipio: s.municipio, distrito: s.distrito }, plantilla)) {
      setError("La ocupación no corresponde a la sección y la plantilla activas.");
      return;
    }
    setEstado(respuesta);
  }

  const elegirVinculo = (v: Vinculo) =>
    ejecutar("Consultando ocupación de la sección…", async () => {
      if (!seccion) return;
      setVinculo(v);
      setPaso("posicion");
      await consultarOcupacion(seccion);
    });

  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoTel, setNuevoTel] = useState("");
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
    });

  const elegirPuesto = (p: PosicionPromocion) => {
    if (!seccion || !vinculo || !contrato || plantilla === null) return;
    const contexto: ContextoPromocion = {
      modulo: "PROMOCION",
      contrato_version: contrato,
      vinculo: { id: vinculo.id, version: vinculo.version, nombre: vinculo.nombre },
      territorio: {
        version_id: seccion.versionId,
        seccion_version_id: seccion.fila[0],
        numero: seccion.fila[1],
        etiqueta: `${ALMOLOYA.nombre} · DL ${seccion.distrito} · Sección ${numeroSeccion(seccion.fila[1])}`,
      },
      posicion: { ...p, plantilla_version: plantilla, posicion_clave: clavePosicion(seccion.fila[0], p) },
    };
    if (!guardarContexto(auth.userId, contexto)) {
      setError("Este navegador no permite guardar la selección. Sal del modo privado o usa otro navegador.");
      return;
    }
    router.push("/captura/ocr");
  };

  if (!puedeCapturar) {
    return (
      <main>
        <BarraSuperior titulo="Capturar en Promoción" volverA="/promocion" />
        <AvisoError titulo="Sin permiso de captura" mensaje="Tu cuenta no tiene permiso de captura en Promoción para Almoloya del Río." />
      </main>
    );
  }
  if (!configurada) {
    return (
      <main>
        <BarraSuperior titulo="Capturar en Promoción" volverA="/promocion" />
        <AvisoError titulo="Plantilla de Promoción no disponible" mensaje="El servidor no devolvió la plantilla activa de Almoloya compatible con esta app." />
      </main>
    );
  }

  const activos = catalogo.vinculos.filter((v) => v.activo && v.nombre.toLocaleLowerCase("es-MX").includes(filtro.trim().toLocaleLowerCase("es-MX")));
  const metas = seccion && promocion.metas.find((m) => m.seccion_version_id === seccion.fila[0] && m.seccion === seccion.fila[1]);
  let puestoPre = estado && seccion && metas && posicionPre ? leerClavePosicion(posicionPre, seccion.fila[0], metas) : null;
  if (puestoPre?.rol === "FAMILIAR" && metas && seccion && estado && puestoPre.familiar > limitesPosicion(metas).familiaresMinimos) {
    const { existentes, siguiente } = familiaresDelPuesto(estado.ocupacion, seccion.fila[0], metas, puestoPre.enlace, puestoPre.rfv);
    if (!existentes.includes(puestoPre.familiar) && siguiente !== puestoPre.familiar) puestoPre = null;
  }
  const cupoPre = puestoPre ? estadoPosicion(estado?.ocupacion.find((f) => f[0] === posicionPre), promocion.candidaturas_por_puesto) : null;

  return (
    <main>
      <BarraSuperior titulo="Capturar en Promoción" volverA="/promocion" descripcion="Elige el puesto y luego toma la foto o escribe los datos." />

      {previo && paso === "seccion" ? (
        <div className="aviso bien">
          <strong>Última selección:</strong> {previo.territorio.etiqueta} · {nombrePosicion(previo.posicion)} · {previo.vinculo.nombre}
          <div className="opciones">
            <Link className="boton" href="/captura/ocr" prefetch={false}>Seguir capturando ahí</Link>
          </div>
        </div>
      ) : null}

      {error ? <AvisoError titulo="No se pudo continuar" mensaje={error} /> : null}
      {cargando ? (
        <p className="estado-proceso" role="status" aria-live="polite">
          <span className="indicador" aria-hidden="true" /> {cargando}
        </p>
      ) : null}

      <ol className="pasos" aria-label="Pasos">
        <li className={paso === "seccion" || paso === "verificando" ? "activo" : "hecho"}>Sección</li>
        <li className={paso === "vinculo" ? "activo" : vinculo ? "hecho" : ""}>Promotor</li>
        <li className={paso === "posicion" ? "activo" : ""}>Puesto</li>
      </ol>

      {paso === "seccion" ? (
        <SelectorSeccion inicio={inicio} accion="CAPTURAR" onElegir={(s) => void ejecutar("Cargando promotores…", () => abrirPromotores(s))} deshabilitado={cargando !== null} />
      ) : null}

      {paso === "vinculo" && seccion ? (
        <section className="tarjeta">
          <h2>Promotor · Sección {numeroSeccion(seccion.fila[1])}</h2>
          <Campo name="filtro_promotor" etiqueta="Buscar promotor" valor={filtro} onChange={setFiltro} />
          {activos.length > 0 ? (
            <ul className="lista">
              {activos.map((v) => (
                <li key={v.id}>
                  <button type="button" className="boton secundario" disabled={cargando !== null} onClick={() => void elegirVinculo(v)}>
                    {v.nombre}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pista">{filtro ? "No hay promotores con ese nombre." : catalogo.cargadoEn !== null ? "Todavía no tienes promotores activos." : "Consulta el catálogo de promotores."}</p>
          )}
          <button type="button" className="boton secundario" disabled={cargando !== null} onClick={() => void refrescarPromotores()}>
            Actualizar promotores
          </button>
          <h2>Nuevo promotor</h2>
          <form onSubmit={(e) => { e.preventDefault(); void crearVinculo(); }}>
            <fieldset disabled={cargando !== null} style={{ border: 0, padding: 0, margin: 0 }}>
              <Campo name="nuevo_nombre" etiqueta="Nombre completo" valor={nuevoNombre} error={erroresVinculo.nombre} onChange={(v) => { setNuevoNombre(v); setErroresVinculo((e) => ({ ...e, nombre: undefined })); }} />
              <Campo name="nuevo_tel" etiqueta="Teléfono" pista="10 dígitos" tipo="telefono" autoComplete="tel" valor={nuevoTel} error={erroresVinculo.telefono} onChange={(v) => { setNuevoTel(v); setErroresVinculo((e) => ({ ...e, telefono: undefined })); }} />
              <button type="submit" className="boton" disabled={nuevoNombre.trim() === "" || nuevoTel.trim() === ""}>
                Guardar promotor
              </button>
            </fieldset>
          </form>
          <div className="opciones">
            <Link className="boton secundario" href="/vinculos" prefetch={false}>Promotores</Link>
            <button type="button" className="boton secundario" disabled={cargando !== null} onClick={() => { setSeccion(null); setError(null); setPaso("seccion"); }}>
              Cambiar sección
            </button>
          </div>
        </section>
      ) : null}

      {paso === "posicion" && seccion ? (
        <section className="tarjeta">
          <h2>Puesto · Sección {numeroSeccion(seccion.fila[1])}</h2>
          {estado ? (
            <p className="pista">{estado.resumen.posiciones_cubiertas}/{estado.resumen.posiciones_previstas} puestos cubiertos · {estado.resumen.candidaturas_provisionales} candidaturas provisionales.</p>
          ) : cargando === null ? (
            <>
              <p className="aviso">Ocupación sin consultar. El servidor asignará el estado al recibir la captura.</p>
              <button type="button" className="boton secundario" onClick={() => void ejecutar("Consultando ocupación de la sección…", () => consultarOcupacion(seccion))}>
                Reintentar ocupación
              </button>
            </>
          ) : null}
          {puestoPre && cupoPre ? (
            <div className="aviso bien">
              <strong>{nombrePosicion(puestoPre)}</strong> · {cupoPre.provisionales}/{promocion.candidaturas_por_puesto}
              {cupoPre.llena ? " · Siguiente candidatura excedente" : ""}
              <div className="opciones">
                <button type="button" className="boton" disabled={cargando !== null} onClick={() => elegirPuesto(puestoPre)}>
                  Capturar en ese puesto
                </button>
              </div>
            </div>
          ) : null}
          {metas ? (
            <MapaPosiciones seccionId={seccion.fila[0]} metas={metas} roles={promocion.roles} cupo={promocion.candidaturas_por_puesto} ocupacion={estado?.ocupacion ?? null} deshabilitado={cargando !== null} onElegir={elegirPuesto} />
          ) : (
            <AvisoError titulo="Sin meta para la sección" mensaje="El servidor no devolvió puestos para esta sección." />
          )}
          <div className="opciones">
            <button type="button" className="boton secundario" disabled={cargando !== null} onClick={() => { setEstado(null); setVinculo(null); setError(null); setPaso("vinculo"); }}>
              Cambiar promotor
            </button>
          </div>
        </section>
      ) : null}
    </main>
  );
}
