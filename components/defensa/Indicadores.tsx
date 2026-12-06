"use client";

import type { Indicadores } from "@/lib/schemas/defensa";

/**
 * Avance de una zona o sección, tal como lo calcula el worker. Recepciones,
 * asignaciones internas y confirmaciones se muestran por separado; nada de
 * esto es acreditación ante el INE. En ámbito parcial no hay datos de RG.
 */
export function IndicadoresAvance({ avance, compacto = false }: { avance: Indicadores; compacto?: boolean }) {
  if (!avance) return <p className="pista">Sin avance calculado todavía.</p>;
  const rg = avance.rg_espacios !== undefined && avance.rg_espacios !== null;
  const rc = (avance.casillas_operables ?? 0) > 0 || (avance.rc_espacios ?? 0) > 0;
  return (
    <div className={compacto ? "avance-compacto" : "kpis"}>
      {rg ? (
        <div className="kpi">
          <span className="kpi-valor">
            {avance.rg_espacios_cubiertos ?? 0}/{avance.rg_espacios}
          </span>
          <span className="kpi-etiqueta">espacios RG cubiertos{avance.rg_porcentaje !== null && avance.rg_porcentaje !== undefined ? ` · ${avance.rg_porcentaje}%` : ""}</span>
        </div>
      ) : avance.parcial ? (
        <div className="kpi">
          <span className="kpi-valor">—</span>
          <span className="kpi-etiqueta">RG: ámbito parcial, no se calcula</span>
        </div>
      ) : null}
      {rc ? (
        <div className="kpi">
          <span className="kpi-valor">
            {avance.rc_espacios_cubiertos ?? 0}/{avance.rc_espacios ?? "?"}
          </span>
          <span className="kpi-etiqueta">espacios RC cubiertos{avance.rc_porcentaje !== null && avance.rc_porcentaje !== undefined ? ` · ${avance.rc_porcentaje}%` : ""}</span>
        </div>
      ) : null}
      {!compacto ? (
        <>
          <div className="kpi">
            <span className="kpi-valor">{(avance.rg_recibidas ?? 0) + (avance.rc_recibidas ?? 0)}</span>
            <span className="kpi-etiqueta">recepciones{rc ? ` (RG ${avance.rg_recibidas ?? "—"} · RC ${avance.rc_recibidas ?? 0})` : ""}</span>
          </div>
          <div className="kpi">
            <span className="kpi-valor">{(avance.rg_confirmadas ?? 0) + (avance.rc_confirmadas ?? 0)}</span>
            <span className="kpi-etiqueta">confirmadas internamente</span>
          </div>
          <div className="kpi">
            <span className="kpi-valor">{(avance.rg_excedentes ?? 0) + (avance.rc_excedentes ?? 0)}</span>
            <span className="kpi-etiqueta">excedentes</span>
          </div>
          {rc ? (
            <div className="kpi">
              <span className="kpi-valor">
                {avance.rc_casillas_cubiertas ?? 0}/{avance.casillas_operables ?? 0}
              </span>
              <span className="kpi-etiqueta">casillas con RC</span>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
