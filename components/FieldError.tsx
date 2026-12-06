"use client";

export function FieldError({ name, message }: { name: string; message?: string | undefined }) {
  if (!message) return null;
  return (
    <strong className="error-campo" id={`error-${name}`} role="alert">
      {message}
    </strong>
  );
}

export function ErrorSummary({ errors, labels }: { errors: Record<string, string>; labels: Record<string, string> }) {
  const entries = Object.entries(errors).filter(([key]) => key !== "_form");
  if (entries.length === 0 && !errors._form) return null;
  return (
    <div className="resumen-errores" data-resumen-errores tabIndex={-1} role="alert">
      <strong>Revisa lo siguiente antes de guardar</strong>
      {errors._form ? <p>{errors._form}</p> : null}
      <ul>
        {entries.map(([key, message]) => (
          <li key={key}>
            {labels[key] ?? key}: {message}
          </li>
        ))}
      </ul>
    </div>
  );
}
