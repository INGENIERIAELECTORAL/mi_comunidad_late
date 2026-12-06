import sharp from "sharp";

/** JPEG sintético con texto: no es una credencial real. */
export async function jpegPrueba(width = 1600, height = 1000, orientation?: number): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#f3e8ff"/>
    <rect x="40" y="40" width="${width - 80}" height="${height - 80}" fill="#fff" stroke="#6B21A8" stroke-width="8"/>
    <text x="80" y="200" font-size="90" font-family="sans-serif" fill="#4C1D95">TARJETA DE PRUEBA</text>
    <text x="80" y="340" font-size="60" font-family="sans-serif" fill="#1A1024">NO ES UNA CREDENCIAL REAL</text>
  </svg>`;
  let img = sharp(Buffer.from(svg)).jpeg({ quality: 85 });
  if (orientation) img = img.withMetadata({ orientation });
  return img.toBuffer();
}
