"use client";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="es-MX">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 24, background: "#F4F8F5", color: "#17251B" }}>
        <h1 style={{ color: "#14532D" }}>Mi comunidad late tuvo un error</h1>
        <p>Lo que ya guardaste en este teléfono sigue ahí. Puedes volver a intentar.</p>
        <button
          type="button"
          onClick={() => reset()}
          style={{ minHeight: 56, width: "100%", background: "#166534", color: "#fff", border: 0, borderRadius: 8, fontWeight: 700, fontSize: 17 }}
        >
          Volver a intentar
        </button>
      </body>
    </html>
  );
}
