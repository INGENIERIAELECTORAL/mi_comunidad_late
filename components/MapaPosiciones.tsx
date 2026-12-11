"use client";

import { useMemo, useState } from "react";
import type { FilaOcupacion, MetasPromocion, PosicionPromocion, RolPromocion } from "@/lib/api/tipos";
import { nombrePosicion } from "@/lib/captura/contexto";
import { clavePosicion, enlacesPermitidos, familiaresDelPuesto, limitesPosicion } from "@/lib/promocion/posiciones";
import { estadoPosicion } from "@/lib/schemas/promocion";

const ETIQUETAS = { ENLACE: "Enlace", RFV: "RFV", FAMILIAR: "Familiar" };

function indices(cantidad: number) {
  return Array.from({ length: cantidad }, (_, i) => i + 1);
}

export function MapaPosiciones({ seccionId, metas, roles, cupo, ocupacion, rolInicial = "", deshabilitado = false, onElegir }: {
  seccionId: number;
  metas: MetasPromocion;
  roles: RolPromocion[];
  cupo: number;
  ocupacion: FilaOcupacion[] | null;
  rolInicial?: RolPromocion | "";
  deshabilitado?: boolean;
  onElegir?: (posicion: PosicionPromocion) => void;
}) {
  const [rol, setRol] = useState<RolPromocion | "">(rolInicial);
  const [enlaceSeleccionado, setEnlace] = useState(0);
  const [rfv, setRfv] = useState(0);
  const porClave = useMemo(() => new Map(ocupacion?.map((fila) => [fila[0], fila])), [ocupacion]);
  const limites = limitesPosicion(metas);
  const enlacesVisibles = enlacesPermitidos(metas);
  const enlace = enlacesVisibles.length === 1
    ? (enlacesVisibles[0] ?? 0)
    : enlacesVisibles.includes(enlaceSeleccionado) ? enlaceSeleccionado : 0;
  const familiares = rol === "FAMILIAR" && enlace && rfv && ocupacion
    ? familiaresDelPuesto(ocupacion, seccionId, metas, enlace, rfv)
    : null;
  const siguienteFamiliar = familiares?.siguiente;

  let posiciones: PosicionPromocion[] = [];
  if (rol === "ENLACE") {
    posiciones = enlacesVisibles.map((e) => ({ rol, enlace: e, rfv: null, familiar: null }));
  } else if (rol === "RFV" && enlace) {
    posiciones = indices(limites.rfvPorEnlace).map((r) => ({ rol, enlace, rfv: r, familiar: null }));
  } else if (rol === "FAMILIAR" && enlace && rfv) {
    posiciones = [...indices(limites.familiaresMinimos), ...(familiares?.existentes ?? [])]
      .map((familiar) => ({ rol, enlace, rfv, familiar }));
  }

  return (
    <>
      <label className="campo">
        <span>Rol</span>
        <select value={rol} disabled={deshabilitado} onChange={(e) => {
          setRol(roles.find((r) => r === e.target.value) ?? "");
          setEnlace(0);
          setRfv(0);
        }}>
          <option value="">Elige…</option>
          {roles.map((r) => <option key={r} value={r}>{ETIQUETAS[r]}</option>)}
        </select>
      </label>
      {rol === "RFV" || rol === "FAMILIAR" ? (
        <label className="campo">
          <span>Enlace</span>
          <select value={enlace || ""} disabled={deshabilitado} onChange={(e) => { setEnlace(Number(e.target.value)); setRfv(0); }}>
            <option value="">Elige…</option>
            {enlacesVisibles.map((n) => <option key={n} value={n}>Enlace {n}</option>)}
          </select>
        </label>
      ) : null}
      {rol === "FAMILIAR" && enlace > 0 ? (
        <label className="campo">
          <span>RFV</span>
          <select value={rfv || ""} disabled={deshabilitado} onChange={(e) => setRfv(Number(e.target.value))}>
            <option value="">Elige…</option>
            {indices(limites.rfvPorEnlace).map((n) => <option key={n} value={n}>RFV {n}</option>)}
          </select>
        </label>
      ) : null}
      {posiciones.length > 0 ? (
        <ul className="posiciones">
          {posiciones.map((p) => {
            const clave = clavePosicion(seccionId, p);
            const nombre = nombrePosicion(p);
            const e = estadoPosicion(porClave.get(clave), cupo);
            const clases = ["posicion", e.cubierta ? "cubierta" : "", e.llena ? "llena" : "", e.excedentes ? "con-excedentes" : "", e.retenidas ? "con-retenidas" : ""].filter(Boolean).join(" ");
            const cupos = ocupacion === null ? "Ocupación sin consultar" : `${e.provisionales}/${cupo} · ${e.cubierta ? "cubierta" : "libre"}`;
            const etiqueta = ocupacion === null ? `${nombre}: ocupación sin consultar` : `${nombre}: ${e.provisionales} de ${cupo} candidaturas, ${e.cubierta ? "cubierta" : "libre"}`;
            const aviso = e.llena ? ", siguiente candidatura excedente" : "";
            const detalle = [
              e.excedentes > 0 ? `${e.excedentes} excedente${e.excedentes === 1 ? "" : "s"}` : "",
              e.retenidas > 0 ? `${e.retenidas} retenida${e.retenidas === 1 ? "" : "s"}` : "",
            ].filter(Boolean).join(" · ");
            const contenido = (
              <>
                <span className="posicion-nombre">{nombre}</span>
                <span className="posicion-cupo">{cupos}</span>
                {e.llena ? <span className="posicion-detalle">Siguiente candidatura excedente</span> : null}
                {detalle ? <span className="posicion-detalle">{detalle}</span> : null}
              </>
            );
            return (
              <li key={clave} className={clases} data-testid={`pos-${clave}`} aria-label={onElegir ? undefined : etiqueta + aviso}>
                {onElegir
                  ? <button type="button" className="posicion-boton" disabled={deshabilitado} aria-label={etiqueta + aviso} onClick={() => onElegir(p)}>{contenido}</button>
                  : contenido}
              </li>
            );
          })}
        </ul>
      ) : null}
      {onElegir && typeof siguienteFamiliar === "number" ? (
        <button
          type="button"
          className="boton secundario"
          disabled={deshabilitado}
          onClick={() => onElegir({ rol: "FAMILIAR", enlace, rfv, familiar: siguienteFamiliar })}
        >
          Agregar puesto familiar {siguienteFamiliar}
        </button>
      ) : null}
    </>
  );
}
