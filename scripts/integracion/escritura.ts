import { randomUUID } from "node:crypto";
import sharp from "sharp";
import {
  entrar,
  escribirInforme,
  imprimir,
  leerConfig,
  medir,
  type Fila,
} from "@/scripts/integracion/comun";
import {
  catalogoTerritorial,
  estadoCapturasPromocion,
  inicio as rpcInicio,
  recibirCapturaPromocion,
  seccionEstadoPromocion,
  vinculoGuardar,
  vinculosSnapshot,
} from "@/lib/api/public";
import {
  estadoCapturasDefensa,
  recibirCapturaDefensa,
  zonaDetalle,
  zonas,
} from "@/lib/api/defensa";
import { confirmarFoto, solicitarFoto } from "@/lib/api/fotos";
import { parseAcusePromocion } from "@/lib/queue/ack-promocion";
import { parseRecepcionDefensa } from "@/lib/queue/ack-defensa";
import { fotosDeAcusePromocion } from "@/lib/fotos/acuse-fotos";
import {
  construirSolicitudDefensa,
  construirSolicitudPromocion,
} from "@/lib/captura/adaptadores";
import { sha256Hex, validarFotoEvidencia } from "@/lib/fotos/validar";
import { validarVinculo } from "@/lib/vinculos/validacion";
import { validarPersona } from "@/lib/captura/persona";
import { tieneAmbitoPromocion } from "@/lib/permisos/ambito-promocion";
import { capturaRgEnZona, opcionesTerritorioDefensa } from "@/lib/permisos/ambito-defensa";
import { clavePosicion } from "@/lib/promocion/posiciones";
import { ALMOLOYA, numeroSeccion } from "@/lib/territorio/almoloya";
import type {
  ContextoDefensa,
  ContextoPromocion,
} from "@/lib/captura/contexto";
import { evaluarVeredicto } from "@/scripts/integracion/veredicto";

/**
 * Escritos sintéticos de Almoloya del Río con autorización expresa.
 *
 *   INTEGRACION_PERMITIR_ESCRITURA=1 npm run integracion:escritura -- --confirmo-autorizacion-expresa [--sin-defensa] [--sin-foto]
 *
 * Se niega a correr sin las dos señales. Todo lo que escribe es SINTÉTICO,
 * pasa las MISMAS validaciones que una captura real (`validarVinculo`,
 * `validarPersona`, `validarFotoEvidencia`) y queda identificado como prueba
 * por su UUID (se imprime al final) y por su texto, sin dígitos en los nombres
 * porque `comun.normalizar_nombre` sólo admite letras, espacio, punto,
 * apóstrofo y guion.
 *
 * Los pasos dependientes se omiten si falla una comprobación indispensable.
 *   1 promotor sintético (alta y reenvío)               ─┐
 *   2 captura Promoción sintética → reenvío idéntico   │ exige 1
 *     (recuperada:true, mismo id) → acuse por consulta │
 *   3 foto sintética: solicitar → subir → RESUBIR      │ exige 2
 *     (debe ser HTTP 409) → confirmar → acuse fotos[]  │
 *   4 Defensa: zona con CAPTURAR → RG titular          │ exige 1
 *     → recibir_captura → estado_capturas              ┘
 *
 * Puede dejar en el servidor un promotor activo, dos capturas y una foto.
 * Los datos quedan identificados como prueba sintética.
 */
/** Una aserción esencial falló: los pasos dependientes del bloque quedan OMITIDOS con este motivo y el bloque siguiente arranca por su cuenta. */
class PasoEsencialFallido extends Error {
  readonly paso: string;
  constructor(paso: string, motivo: string) {
    super(motivo);
    this.name = "PasoEsencialFallido";
    this.paso = paso;
  }
}

const MARCA = "PRUEBA SINTETICA NO ES PERSONA REAL"; // sólo letras: pasa comun.normalizar_nombre
const NOMBRE_VINCULO = "PRUEBA SINTETICA VINCULO DE INTEGRACION";
const TELEFONO_SINTETICO = "7290000000";

type Omision = { paso: string; rpc: string; motivo: string };

async function main() {
  const cfg = leerConfig();
  if ("faltan" in cfg) {
    console.error("Faltan variables en .env.local →", cfg.faltan.join(", "));
    process.exit(2);
  }
  if (
    !cfg.permitirEscritura ||
    !process.argv.includes("--confirmo-autorizacion-expresa")
  ) {
    console.error(
      "BLOQUEADO: escribir en el proyecto exige INTEGRACION_PERMITIR_ESCRITURA=1 y la bandera --confirmo-autorizacion-expresa, tras autorización expresa del responsable.",
    );
    process.exit(3);
  }
  const sinDefensa = process.argv.includes("--sin-defensa");
  const sinFoto = process.argv.includes("--sin-foto");

  // Validaciones locales ANTES de tocar la red: lo sintético debe ser tan válido como lo real.
  const vinculoOk = validarVinculo(NOMBRE_VINCULO, TELEFONO_SINTETICO);
  if (!vinculoOk.ok)
    throw new Error(
      `El vínculo sintético no pasa validarVinculo: ${JSON.stringify(vinculoOk.errores)}`,
    );
  const sufijo = randomUUID().slice(0, 8).toUpperCase();
  const personaOk = validarPersona({
    nombre_completo: MARCA,
    clave_elector: `PRUEBA${sufijo}`,
    celular: "",
    seccion_ine: "",
    domicilio_estado: "NO_PRESENTE",
    domicilio: "",
    ocr_original: null,
    ocr_calidad: "",
  });
  if (!personaOk.ok)
    throw new Error("La persona sintética no pasa validarPersona");
  const persona = personaOk.persona;

  const filas: Fila[] = [];
  const omitidos: Omision[] = [];
  const notas: string[] = [
    `Escrituras sintéticas identificadas por UUID; nombres sólo con letras (${NOMBRE_VINCULO} / ${MARCA}); clave sintética PRUEBA${sufijo}.`,
  ];
  const omitir = (paso: string, rpc: string, motivo: string) => {
    omitidos.push({ paso, rpc, motivo });
    filas.push({ paso, rpc, resultado: "OMITIDO", ms: 0, detalle: motivo });
  };
  const afirmar = (
    paso: string,
    rpc: string,
    condicion: boolean,
    detalleOk: string,
    detalleFallo: string,
  ) => {
    filas.push({
      paso,
      rpc,
      resultado: condicion ? "OK" : "FALLO",
      ms: 0,
      detalle: condicion ? detalleOk : detalleFallo,
    });
    return condicion;
  };

  const { puerto, supabase, userId } = await entrar(cfg);
  const inicio = await rpcInicio(puerto);
  if (inicio.promocion.modelo !== "ALMOLOYA_V1" || inicio.territorio.activa?.entidad !== ALMOLOYA.entidad) {
    await supabase.auth.signOut();
    console.error("El destino no devolvió el catálogo de Almoloya del Río.");
    process.exit(4);
  }
  const vinculoId = randomUUID();
  let vinculoCreado = false;
  let versionVinculo = 1;
  const solicitudVinculo = {
    p_vinculo_id: vinculoId,
    p_nombre_completo: vinculoOk.nombre,
    p_telefono: vinculoOk.telefono,
    p_version_esperada: null,
  };

  try {
    // ---------------- 1. Vínculo sintético ----------------
    const alta = await medir(
      filas,
      "1 Alta de vínculo sintético",
      "public.captura_vinculo_guardar",
      () => vinculoGuardar(puerto, solicitudVinculo),
      (r) =>
        `cambio=${r.cambio} version=${r.version} activo=${r.activo} catalogo_version=${r.catalogo_version}`,
    );
    if (alta) {
      vinculoCreado = true;
      versionVinculo = alta.version;
      afirmar(
        "1 Alta devuelve ALTA del mismo vinculo_id",
        "public.captura_vinculo_guardar",
        alta.cambio === "ALTA" &&
          alta.vinculo_id.toLowerCase() === vinculoId.toLowerCase() &&
          alta.activo === true,
        "cambio=ALTA, mismo id, activo",
        `cambio=${alta.cambio} id_igual=${alta.vinculo_id.toLowerCase() === vinculoId.toLowerCase()} activo=${alta.activo}`,
      );
      const reintento = await medir(
        filas,
        "1 Reenvío del alta del promotor",
        "public.captura_vinculo_guardar",
        () => vinculoGuardar(puerto, solicitudVinculo),
        (r) => `cambio=${r.cambio} version=${r.version}`,
      );
      if (reintento)
        afirmar(
          "1 Alta idempotente conserva UUID y versión",
          "public.captura_vinculo_guardar",
          reintento.cambio === "SIN_CAMBIOS" && reintento.vinculo_id === alta.vinculo_id && reintento.version === alta.version,
          "SIN_CAMBIOS, mismo id y versión",
          `cambio=${reintento.cambio} version=${reintento.version}`,
        );
      const snap = await medir(
        filas,
        "1 Snapshot contiene el vínculo",
        "public.captura_vinculos_snapshot",
        () => vinculosSnapshot(puerto, null),
        (v) =>
          v.sin_cambios ? "sin_cambios" : `vinculos=${v.vinculos.length}`,
      );
      const fila =
        snap && !snap.sin_cambios
          ? snap.vinculos.find(
              (f) => String(f[0]).toLowerCase() === vinculoId.toLowerCase(),
            )
          : undefined;
      afirmar(
        "1 El snapshot conserva el teléfono y la versión del promotor",
        "public.captura_vinculos_snapshot",
        fila !== undefined &&
          fila[2] === vinculoOk.telefono &&
          Number(fila[4]) === versionVinculo &&
          fila[3] === true,
        `version=${versionVinculo}, activo, teléfono coincide`,
        fila
          ? `version_snapshot=${String(fila[4])} activo=${String(fila[3])}`
          : "no aparece en el snapshot",
      );
    }

    // ---------------- 2. Captura de Promoción ----------------
    let capturaPromocion: string | null = null;
    try {
      if (!vinculoCreado)
        omitir(
          "2 Captura Promoción",
          "public.promocion_recibir_captura",
          "depende del vínculo (paso 1 falló)",
        );
      else if (!tieneAmbitoPromocion(inicio, "CAPTURAR"))
        omitir(
          "2 Captura Promoción",
          "public.promocion_recibir_captura",
          "la cuenta no tiene CAPTURAR en PROMOCION",
        );
      else {
        const version = inicio.territorio.activa.version_id;
        const cat = await medir(
          filas,
          "2 Catálogo territorial del ámbito",
          "public.captura_catalogo_territorial",
          () => catalogoTerritorial(puerto, {
            p_modulo: "PROMOCION",
            p_version_id: version,
            p_municipio_clave: ALMOLOYA.municipio,
            p_distrito_local: ALMOLOYA.distritoLocal,
          }),
          (c) => `secciones=${c.secciones.length}`,
        );
        const { contrato_version, plantilla_activa, metas } = inicio.promocion;
        let destino: Pick<ContextoPromocion, "territorio" | "posicion"> | undefined;
        for (const [idSeccion, numero] of cat?.secciones ?? []) {
          const meta = metas.find((m) => m.seccion_version_id === idSeccion && m.seccion === numero);
          if (!meta || plantilla_activa === null) continue;
          const estado = await medir(
            filas,
            `2 Ocupación de sección ${numeroSeccion(numero)}`,
            "public.promocion_seccion_estado",
            () => seccionEstadoPromocion(puerto, idSeccion),
            (r) => `fuente=${r.fuente} puestos_con_actividad=${r.ocupacion.length}`,
          );
          if (!estado || estado.plantilla_version !== plantilla_activa) continue;
          const ocupados = new Set(estado.ocupacion.filter((f) => f[1] >= 2).map((f) => f[0]));
          for (let enlace = 1; enlace <= meta.enlaces; enlace++) {
            const pos = { rol: "ENLACE" as const, enlace, rfv: null, familiar: null };
            const clave = clavePosicion(idSeccion, pos);
            if (ocupados.has(clave)) continue;
            destino = {
              territorio: { version_id: version, seccion_version_id: idSeccion, numero, etiqueta: numeroSeccion(numero) },
              posicion: { ...pos, plantilla_version: plantilla_activa, posicion_clave: clave },
            };
            break;
          }
          if (destino) break;
        }
        if (!destino || !contrato_version)
          omitir(
            "2 Captura Promoción",
            "public.promocion_recibir_captura",
            "sin puesto de enlace con cupo provisional dentro del ámbito",
          );
        else {
          const contexto: ContextoPromocion = {
            modulo: "PROMOCION",
            contrato_version,
            vinculo: {
              id: vinculoId,
              version: versionVinculo,
              nombre: vinculoOk.nombre,
            },
            ...destino,
          };
          const id = randomUUID();
          const solicitud = construirSolicitudPromocion(
            contexto,
            persona,
            id,
            new Date().toISOString(),
            "integracion-node",
          );
          const ack = await medir(
            filas,
            `2 Captura sintética (sección ${destino.territorio.etiqueta}, ${destino.posicion.posicion_clave})`,
            "public.promocion_recibir_captura",
            () => recibirCapturaPromocion(puerto, solicitud),
            (r) =>
              `estado_recepcion=${String(r.estado_recepcion)} candidatura=${String((r.candidatura as { estado?: unknown } | undefined)?.estado)} recuperada=${String(r.recuperada)}`,
          );
          if (ack) {
            const v = parseAcusePromocion({ ok: true, ...ack }, id);
            if (
              afirmar(
                "2 Acuse válido para la cola (parseAcusePromocion)",
                "public.promocion_recibir_captura",
                v.outcome === "CONFIRMADO" && ack.recuperada === false,
                "CONFIRMADO, recuperada=false",
                v.outcome === "AMBIGUO"
                  ? `AMBIGUO:${v.reason}`
                  : `recuperada=${String(ack.recuperada)}`,
              )
            )
              capturaPromocion = id;
            // Idempotencia: el MISMO captura_id otra vez → recuperada:true, mismo id, sin crear otra.
            const re = await medir(
              filas,
              "2 Reenvío idéntico (idempotencia)",
              "public.promocion_recibir_captura",
              () => recibirCapturaPromocion(puerto, solicitud),
              (r) =>
                `recuperada=${String(r.recuperada)} estado_recepcion=${String(r.estado_recepcion)}`,
            );
            // Aserción ESENCIAL: sin idempotencia comprobada no se sigue (ni acuse, ni foto).
            const idem =
              re !== undefined &&
              afirmar(
                "2 El reenvío devuelve recuperada:true con el mismo captura_id",
                "public.promocion_recibir_captura",
                re.recuperada === true &&
                  String(re.captura_id).toLowerCase() === id.toLowerCase() &&
                  re.estado_recepcion === ack.estado_recepcion,
                "recuperada=true, mismo id, mismo estado",
                `recuperada=${String(re.recuperada)} id_igual=${String(re.captura_id).toLowerCase() === id.toLowerCase()}`,
              );
            if (!idem) {
              capturaPromocion = null;
              omitir(
                "2 Acuse por consulta",
                "public.captura_estado",
                "aserción esencial de idempotencia fallida: no se continúa",
              );
            } else {
              const est = await medir(
                filas,
                "2 Acuse por consulta",
                "public.captura_estado",
                () => estadoCapturasPromocion(puerto, [id]),
                (r) => `capturas=${r.capturas.length}`,
              );
              const fila = est?.capturas.find(
                (c) => c.captura_id.toLowerCase() === id.toLowerCase(),
              );
              const encontrada =
                est !== undefined &&
                afirmar(
                  "2 captura_estado encuentra la captura con el mismo estado",
                  "public.captura_estado",
                  fila !== undefined &&
                    fila.estado_recepcion === ack.estado_recepcion,
                  `estado_recepcion=${String(ack.estado_recepcion)}`,
                  fila
                    ? `estado_consulta=${String(fila.estado_recepcion)} ≠ ${String(ack.estado_recepcion)}`
                    : "no encontrada en el acuse",
                );
              if (!encontrada) capturaPromocion = null; // la foto exige una captura cuyo acuse se pueda consultar
            }
          }
        }
      }
    } catch (e) {
      if (!(e instanceof PasoEsencialFallido)) throw e;
      capturaPromocion = null;
      omitir(e.paso, "—", e.message);
    }

    // ---------------- 3. Fotografía privada ----------------
    try {
      if (sinFoto)
        omitir("3 Foto", "public.captura_foto_solicitar", "--sin-foto");
      else if (!capturaPromocion)
        omitir(
          "3 Foto",
          "public.captura_foto_solicitar",
          "depende de una captura con acuse (paso 2)",
        );
      else {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760"><rect width="100%" height="100%" fill="#f3e8ff"/><text x="60" y="200" font-size="64" font-family="sans-serif" fill="#4C1D95">PRUEBA SINTETICA</text><text x="60" y="330" font-size="56" font-family="sans-serif" fill="#1A1024">NO ES UNA CREDENCIAL REAL</text><text x="60" y="460" font-size="40" font-family="sans-serif" fill="#1A1024">${sufijo}</text></svg>`;
        const bytes = new Uint8Array(
          await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer(),
        );
        const val = validarFotoEvidencia(bytes, inicio.limites);
        if (!val.ok)
          omitir(
            "3 Foto",
            "public.captura_foto_solicitar",
            `la imagen sintética no pasa la validación local: ${val.motivo}`,
          );
        else {
          const fotoId = randomUUID();
          const sha = await sha256Hex(bytes);
          const sol = await medir(
            filas,
            "3 Solicitar ruta de foto",
            "public.captura_foto_solicitar",
            () =>
              solicitarFoto(puerto, {
                p_captura_id: capturaPromocion!,
                p_foto_id: fotoId,
                p_tipo: "INE_FRENTE",
                p_mime: "image/jpeg",
                p_bytes: bytes.byteLength,
                p_sha256: sha,
                p_reemplazar: false,
              }),
            (r) =>
              `${r.kind}${r.kind === "AUTORIZADA" ? ` bucket=${r.bucket} version=${r.version} recuperada=${r.recuperada} (ruta no impresa)` : ""}`,
          );
          if (sol?.kind !== "AUTORIZADA")
            omitir(
              "3 Subida y confirmación",
              "storage/v1/object",
              `la solicitud no autorizó (${sol?.kind ?? "fallo"})`,
            );
          else {
            const rutaOk = afirmar(
              "3 La ruta concedida es del bucket privado acordado",
              "public.captura_foto_solicitar",
              sol.bucket === "bc-capturas-privadas" &&
                sol.object_path.endsWith(`/${fotoId}.jpg`),
              "bucket=bc-capturas-privadas, ruta termina en <foto_id>.jpg",
              `bucket=${sol.bucket}`,
            );
            if (!rutaOk)
              throw new PasoEsencialFallido(
                "3 Subida",
                "la ruta concedida no es la acordada: no se sube nada",
              );
            const t0 = Date.now();
            const { error } = await supabase.storage
              .from(sol.bucket)
              .upload(
                sol.object_path,
                new Blob([bytes], { type: "image/jpeg" }),
                { contentType: "image/jpeg", upsert: false },
              );
            filas.push({
              paso: "3 Subida privada (ruta del servidor, sin upsert)",
              rpc: "storage/v1/object",
              resultado: error ? "FALLO" : "OK",
              ms: Date.now() - t0,
              detalle: error
                ? `${String((error as { statusCode?: unknown }).statusCode ?? "")} ${error.message}`
                : `bytes=${bytes.byteLength}`,
            });
            if (error)
              omitir(
                "3 Resubida y confirmación",
                "storage/v1/object",
                "la primera subida falló",
              );
            else {
              const t1 = Date.now();
              const { error: e2 } = await supabase.storage
                .from(sol.bucket)
                .upload(
                  sol.object_path,
                  new Blob([bytes], { type: "image/jpeg" }),
                  { contentType: "image/jpeg", upsert: false },
                );
              const status = Number(
                (e2 as { statusCode?: unknown } | null)?.statusCode ??
                  (e2 as { status?: unknown } | null)?.status ??
                  NaN,
              );
              filas.push({
                paso: "3 Resubida idéntica → exactamente HTTP 409",
                rpc: "storage/v1/object",
                resultado: status === 409 ? "OK" : "FALLO",
                ms: Date.now() - t1,
                detalle: e2
                  ? `HTTP ${Number.isFinite(status) ? status : "?"} ${e2.message}`
                  : "Storage aceptó una segunda escritura: la política sin UPDATE no se cumplió",
              });
              if (status !== 409)
                throw new PasoEsencialFallido(
                  "3 Confirmación",
                  "la resubida no devolvió 409: no se confirma hasta revisar la política de Storage",
                );
              const conf = await medir(
                filas,
                "3 Confirmar foto",
                "public.captura_foto_confirmar",
                () => confirmarFoto(puerto, fotoId),
                (r) =>
                  `${r.kind}${r.kind === "CONFIRMADA" ? ` bytes_verificados=${r.bytes_verificados} mime=${r.mime_verificado} verificacion_contenido=${r.verificacion_contenido}` : r.kind === "RECHAZADA" ? ` motivo=${r.motivo}` : ""}`,
              );
              const confOk =
                conf !== undefined &&
                afirmar(
                  "3 Confirmación: CONFIRMADA con los bytes subidos y verificación PENDIENTE",
                  "public.captura_foto_confirmar",
                  conf.kind === "CONFIRMADA" &&
                    conf.bytes_verificados === bytes.byteLength &&
                    conf.verificacion_contenido === "PENDIENTE",
                  "CONFIRMADA, bytes iguales, PENDIENTE",
                  conf.kind === "CONFIRMADA"
                    ? `bytes=${conf.bytes_verificados}/${bytes.byteLength} verificacion=${conf.verificacion_contenido}`
                    : conf.kind,
                );
              if (!confOk)
                throw new PasoEsencialFallido(
                  "3 Segunda confirmación y acuse",
                  "la confirmación no fue CONFIRMADA con los bytes esperados",
                );
              const conf2 = await medir(
                filas,
                "3 Confirmar otra vez (recuperada)",
                "public.captura_foto_confirmar",
                () => confirmarFoto(puerto, fotoId),
                (r) => r.kind,
              );
              if (conf2)
                afirmar(
                  "3 La segunda confirmación es YA_CONFIRMADA (no CONFIRMADA ni REEMPLAZADA)",
                  "public.captura_foto_confirmar",
                  conf2.kind === "YA_CONFIRMADA",
                  "YA_CONFIRMADA",
                  conf2.kind,
                );
              const est = await medir(
                filas,
                "3 Acuse con fotos[]",
                "public.captura_estado",
                () => estadoCapturasPromocion(puerto, [capturaPromocion!]),
                (r) =>
                  (fotosDeAcusePromocion(r.capturas[0]) ?? [])
                    .map((f) => `${f.tipo}:${f.estado}:${f.verificacion}`)
                    .join(" ") || "sin fotos",
              );
              if (est) {
                const mia = (
                  fotosDeAcusePromocion(
                    est.capturas.find(
                      (c) =>
                        c.captura_id.toLowerCase() ===
                        capturaPromocion!.toLowerCase(),
                    ),
                  ) ?? []
                ).find((f) => f.foto_id.toLowerCase() === fotoId.toLowerCase());
                afirmar(
                  "3 El acuse lista la foto como CONFIRMADA (verificación PENDIENTE o VERIFICADO)",
                  "public.captura_estado",
                  mia !== undefined &&
                    mia.estado === "CONFIRMADA" &&
                    (mia.verificacion === "PENDIENTE" ||
                      mia.verificacion === "VERIFICADO"),
                  `estado=${mia?.estado} verificacion=${mia?.verificacion}`,
                  mia
                    ? `estado=${mia.estado} verificacion=${mia.verificacion}`
                    : "la foto no aparece en fotos[]",
                );
              }
              notas.push(
                `La verificación de contenido la hace bc_verificar_fotos (cada 5 min): \`npm run integracion:lectura-foto -- ${capturaPromocion}\` más tarde. El worker no se invoca aquí.`,
              );
            }
          }
        }
      }
    } catch (e) {
      if (!(e instanceof PasoEsencialFallido)) throw e;
      omitir(e.paso, "—", e.message);
    }

    // ---------------- 4. Defensa: RG sintético ----------------
    try {
      if (sinDefensa)
        omitir("4 Defensa", "defensa_api.recibir_captura", "--sin-defensa");
      else if (!vinculoCreado)
        omitir(
          "4 Defensa",
          "defensa_api.recibir_captura",
          "depende del vínculo (paso 1 falló)",
        );
      else if (opcionesTerritorioDefensa(inicio, "CAPTURAR").distritos.length === 0)
        omitir(
          "4 Defensa",
          "defensa_api.recibir_captura",
          "la cuenta no tiene CAPTURAR en DEFENSA",
        );
      else {
        const pag = await medir(
          filas,
          `4 Zonas DL ${ALMOLOYA.distritoLocal}`,
          "defensa_api.get_zonas",
          () => zonas(puerto, {
            p_cuenta_id: inicio.cuenta.cuenta_id,
            p_distrito_local: ALMOLOYA.distritoLocal,
            p_municipio_ine: ALMOLOYA.municipio,
            p_despues_de: null,
            p_limite: 50,
          }),
          (z) => `zonas=${z.zonas.length} org_version=${z.org_version_id}`,
        );
        // Los indicadores sólo dan totales RG. Una zona sin actividad RG evita ocupar un puesto con candidaturas.
        let objetivo: Awaited<ReturnType<typeof zonaDetalle>> | undefined;
        for (const z of pag?.zonas ?? []) {
          const det = await medir(
            filas,
            `4 Detalle ${z.clave_rg}`,
            "defensa_api.get_zona_detalle",
            () => zonaDetalle(puerto, { p_cuenta_id: inicio.cuenta.cuenta_id, p_zona_uid: z.zona_uid }),
            (d) => `secciones=${d.secciones.length} ambito_completo=${d.ambito_completo}`,
          );
          if (det && capturaRgEnZona(inicio.permisos, det) && !det.pendiente_refresco && (det.avance?.rg_recibidas ?? 0) === 0) {
            objetivo = det;
            break;
          }
        }
        if (!objetivo)
          omitir(
            "4 Defensa",
            "defensa_api.recibir_captura",
            "no se encontró una zona autorizada sin registros RG y con información actualizada",
          );
        else {
          const contexto: ContextoDefensa = {
            modulo: "DEFENSA",
            org_version_id: objetivo.org_version_id,
            cuenta_id: inicio.cuenta.cuenta_id,
            rol: "RG",
            calidad: "TITULAR",
            zona_uid: objetivo.zona.zona_uid,
            casilla_uid: null,
            etiqueta: objetivo.zona.clave_rg,
            vinculo: {
              id: vinculoId,
              version: versionVinculo,
              nombre: vinculoOk.nombre,
            },
          };
          const id = randomUUID();
          const solicitud = construirSolicitudDefensa(contexto, persona, id);
          const ack = await medir(
            filas,
            `4 recibir_captura RG titular sintético (${objetivo.zona.clave_rg})`,
            "defensa_api.recibir_captura",
            () => recibirCapturaDefensa(puerto, solicitud),
            (r) =>
              `recepcion=${r.recepcion} estado_asignacion=${String(r.estado_asignacion)} version_activa=${String(r.version_activa)} version_obsoleta=${String(r.version_obsoleta)} vinculo=${String(r.vinculo)}`,
          );
          if (ack) {
            const v = parseRecepcionDefensa(ack, id);
            const ackOk = afirmar(
              "4 Acuse Defensa válido para la cola; recepción NUEVA; vínculo VIGENTE; versión no obsoleta",
              "defensa_api.recibir_captura",
              v.outcome === "CONFIRMADO" &&
                ack.recepcion === "NUEVA" &&
                ack.vinculo === "VIGENTE" &&
                ack.version_obsoleta === false,
              "CONFIRMADO/NUEVA/VIGENTE",
              v.outcome === "AMBIGUO"
                ? `AMBIGUO:${v.reason}`
                : `recepcion=${ack.recepcion} vinculo=${String(ack.vinculo)} obsoleta=${String(ack.version_obsoleta)}`,
            );
            if (!ackOk)
              throw new PasoEsencialFallido(
                "4 Reenvío y estado_capturas",
                "el acuse de recibir_captura no es el esperado",
              );
            const re = await medir(
              filas,
              "4 Reenvío idéntico (idempotencia DF)",
              "defensa_api.recibir_captura",
              () => recibirCapturaDefensa(puerto, solicitud),
              (r) => `recepcion=${r.recepcion}`,
            );
            if (re)
              afirmar(
                "4 El reenvío devuelve REPETIDA con el mismo captura_id",
                "defensa_api.recibir_captura",
                re.recepcion === "REPETIDA" &&
                  String(re.captura_id).toLowerCase() === id.toLowerCase(),
                "REPETIDA, mismo id",
                `recepcion=${re.recepcion} id_igual=${String(re.captura_id).toLowerCase() === id.toLowerCase()}`,
              );
            const est = await medir(
              filas,
              "4 estado_capturas",
              "defensa_api.estado_capturas",
              () => estadoCapturasDefensa(puerto, [id]),
              (r) => `filas=${r.length}`,
            );
            if (est) {
              const fila = est.find(
                (c) => String(c.captura_id).toLowerCase() === id.toLowerCase(),
              );
              afirmar(
                "4 estado_capturas encuentra la captura con estado_asignacion y foto SIN_FOTO",
                "defensa_api.estado_capturas",
                fila !== undefined &&
                  typeof fila.estado_asignacion === "string" &&
                  fila.foto === "SIN_FOTO",
                `estado_asignacion=${String(fila?.estado_asignacion)} foto=${String(fila?.foto)}`,
                fila
                  ? `estado_asignacion=${String(fila.estado_asignacion)} foto=${String(fila.foto)}`
                  : "no encontrada",
              );
            }
            notas.push(
              `Captura Defensa sintética: ${id} (RG titular).`,
            );
          }
        }
      }
    } catch (e) {
      if (!(e instanceof PasoEsencialFallido)) throw e;
      omitir(e.paso, "—", e.message);
    }
    notas.push(`Captura Promoción sintética: ${capturaPromocion ?? "—"}.`);
  } catch (e) {
    filas.push({
      paso: "Excepción no controlada",
      rpc: "—",
      resultado: "FALLO",
      ms: 0,
      detalle: e instanceof Error ? `${e.name}: ${e.message}` : "error",
    });
  } finally {
    await supabase.auth.signOut().catch(() => undefined);
    notas.push(
      `Usuario de pruebas: ${userId.slice(0, 8)}…. Promotor sintético: ${vinculoId}${vinculoCreado ? " (activo)" : " (alta sin confirmar)"}.`,
    );
    if (omitidos.length > 0)
      notas.push(
        `Pasos omitidos por dependencias o banderas: ${omitidos.map((o) => `${o.paso} (${o.motivo})`).join("; ")}.`,
      );
    const veredicto = evaluarVeredicto(filas, { sinFoto, sinDefensa });
    notas.push(
      veredicto.exito
        ? "VEREDICTO: ÉXITO — todos los bloques obligatorios se ejecutaron y pasaron."
        : `VEREDICTO: NO SUPERADO — ${veredicto.motivos.join(" | ")}`,
    );
    imprimir(filas);
    for (const m of veredicto.motivos) console.error(`NO SUPERADO: ${m}`);
    console.info(
      `\nInforme: ${escribirInforme("escritura", "Integración real — escrituras sintéticas autorizadas", filas, notas)}`,
    );
    process.exitCode = veredicto.exito ? 0 : 1;
  }
}

void main();
