"use client";

import { FieldError } from "@/components/FieldError";
import { maxLengthHtml, normalizarEntrada, progresoEntrada, REGLAS, type TipoEntrada } from "@/lib/ui/entrada";

export function Campo({
  name,
  etiqueta,
  valor,
  error,
  onChange,
  pista,
  tipo = "texto",
  inputMode,
  maxLength,
  multilinea,
  autoComplete,
}: {
  name: string;
  etiqueta: string;
  valor: string;
  error?: string | undefined;
  onChange: (value: string) => void;
  pista?: string;
  /** Formato conocido: normaliza al escribir y al pegar, y muestra progreso. */
  tipo?: TipoEntrada;
  inputMode?: "text" | "numeric" | "tel";
  maxLength?: number;
  multilinea?: boolean;
  autoComplete?: string;
}) {
  const regla = REGLAS[tipo];
  const progreso = progresoEntrada(tipo, valor);

  const common = {
    id: name,
    name,
    value: valor,
    "aria-invalid": Boolean(error),
    "aria-describedby": error ? `error-${name}` : progreso ? `progreso-${name}` : undefined,
    autoComplete: autoComplete ?? "off",
  };

  // Un único punto de entrada para teclado, pegado, autocompletado y dictado:
  // todos acaban disparando `change`, así que normalizar aquí los cubre todos.
  const manejar = (raw: string) => onChange(normalizarEntrada(tipo, raw));

  return (
    <label className="campo" htmlFor={name}>
      <span className="campo-encabezado">
        <span className="campo-etiqueta">
          {etiqueta} {pista ? <span className="pista">{pista}</span> : null}
        </span>
        {progreso ? (
          <span
            className={`contador ${progreso.completo ? "completo" : ""}`}
            id={`progreso-${name}`}
            aria-label={`${valor.length} de ${regla.longitud} caracteres`}
          >
            {progreso.texto}
          </span>
        ) : null}
      </span>

      {multilinea ? (
        <textarea {...common} maxLength={maxLength} onChange={(event) => manejar(event.target.value)} />
      ) : (
        <input
          {...common}
          inputMode={inputMode ?? regla.inputMode}
          maxLength={maxLengthHtml(tipo, maxLength)}
          onChange={(event) => manejar(event.target.value)}
        />
      )}

      <FieldError name={name} message={error} />
    </label>
  );
}
