"use client";

import { Campo } from "@/components/Campo";
import { FieldError } from "@/components/FieldError";
import type { ValoresPersona } from "@/lib/captura/persona";
import type { FieldErrors } from "@/lib/ui/form-errors";

/**
 * Los campos de `persona`, iguales para OCR y manual y para los dos módulos.
 * `basica` oculta la sección y resume el domicilio a la pregunta de tres
 * opciones; nunca oculta la Clave de Elector porque el servidor la exige.
 */
export function FormularioPersona({
  valores,
  errores,
  onChange,
  basica = false,
  leidaPorOcr = false,
}: {
  valores: ValoresPersona;
  errores: FieldErrors;
  onChange: (patch: Partial<ValoresPersona>) => void;
  basica?: boolean;
  leidaPorOcr?: boolean;
}) {
  return (
    <>
      {leidaPorOcr ? <p className="pista">Los datos leídos de la credencial están abajo. Compáralos con la credencial y corrige lo que haga falta.</p> : null}

      <Campo name="nombre_completo" etiqueta="Nombre completo" valor={valores.nombre_completo} error={errores.nombre_completo} onChange={(v) => onChange({ nombre_completo: v })} />
      <Campo
        name="clave_elector"
        etiqueta="Clave de Elector"
        tipo="clave_elector"
        pista="18 caracteres en la credencial"
        valor={valores.clave_elector}
        error={errores.clave_elector}
        onChange={(v) => onChange({ clave_elector: v })}
      />
      <Campo name="celular" etiqueta="Celular" pista="opcional, 10 dígitos" tipo="telefono" autoComplete="tel" valor={valores.celular} error={errores.celular} onChange={(v) => onChange({ celular: v })} />
      {!basica ? (
        <Campo name="seccion_ine" etiqueta="Sección" pista="como aparece en la credencial" inputMode="numeric" maxLength={10} valor={valores.seccion_ine} error={errores.seccion_ine} onChange={(v) => onChange({ seccion_ine: v })} />
      ) : null}

      <h2>Domicilio de la credencial</h2>
      <div className="opciones" role="group" aria-label="Domicilio">
        <button
          type="button"
          className={`boton ${valores.domicilio_estado === "PRESENTE" ? "" : "secundario"}`}
          aria-pressed={valores.domicilio_estado === "PRESENTE"}
          onClick={() => onChange({ domicilio_estado: "PRESENTE" })}
        >
          Se lee: lo escribo
        </button>
        <button
          type="button"
          className={`boton ${valores.domicilio_estado === "ILEGIBLE" ? "" : "secundario"}`}
          aria-pressed={valores.domicilio_estado === "ILEGIBLE"}
          onClick={() => onChange({ domicilio_estado: "ILEGIBLE", domicilio: "" })}
        >
          Está ilegible
        </button>
        <button
          type="button"
          className={`boton ${valores.domicilio_estado === "NO_PRESENTE" ? "" : "secundario"}`}
          aria-pressed={valores.domicilio_estado === "NO_PRESENTE"}
          onClick={() => onChange({ domicilio_estado: "NO_PRESENTE", domicilio: "" })}
        >
          No aparece en la credencial
        </button>
      </div>
      <FieldError name="domicilio_estado" message={errores.domicilio_estado} />

      {valores.domicilio_estado === "PRESENTE" ? (
        <div style={{ marginTop: 16 }}>
          <Campo name="domicilio" etiqueta="Domicilio" pista="tal como aparece impreso" multilinea valor={valores.domicilio} error={errores.domicilio} onChange={(v) => onChange({ domicilio: v })} />
        </div>
      ) : null}
    </>
  );
}
