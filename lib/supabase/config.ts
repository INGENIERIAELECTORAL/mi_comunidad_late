/**
 * Comprobación PURA de la configuración pública, sin crear el cliente.
 * Se puede evaluar durante el render (también en SSR) porque sólo lee
 * variables `NEXT_PUBLIC_*` incrustadas en el build.
 */
export function configPublicaDisponible(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
