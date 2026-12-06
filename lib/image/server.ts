import "server-only";
import { ImageRejection, MAX_IMAGE_BYTES, validateImageBytes, type CheckedImage } from "@/lib/image/validate";

export { ImageRejection, MAX_IMAGE_BYTES, validateImageBytes };
export type { CheckedImage };

/**
 * Multipart endurecido (hallazgo MEDIO M-11): exactamente una parte `image`,
 * sin campos extra, con corte por `Content-Length` antes de materializar el
 * cuerpo cuando la cabecera existe, y verificación posterior por bytes reales.
 */
export async function readSingleImagePart(request: Request): Promise<CheckedImage> {
  const declaredLength = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES + 64 * 1024) {
    throw new ImageRejection(413, "IMAGE_TOO_LARGE");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ImageRejection(400, "MULTIPART_INVALID");
  }

  if ([...form.keys()].some((key) => key !== "image")) {
    throw new ImageRejection(400, "MULTIPART_UNEXPECTED_FIELD");
  }

  const parts = form.getAll("image");
  if (parts.length !== 1) throw new ImageRejection(400, "MULTIPART_IMAGE_COUNT");

  const part = parts[0];
  if (!(part instanceof File)) throw new ImageRejection(400, "IMAGE_REQUIRED");
  if (part.size > MAX_IMAGE_BYTES) throw new ImageRejection(413, "IMAGE_TOO_LARGE");

  return validateImageBytes(new Uint8Array(await part.arrayBuffer()));
}
