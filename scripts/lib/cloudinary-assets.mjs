/**
 * Archivos guardados en Cloudinary bajo la carpeta base, de los dos tipos de entrega: público
 * (`upload`, fotos y comprobantes anteriores) y autenticado (comprobantes). Solo lee.
 */
export const DELIVERY_TYPES = ['upload', 'authenticated'];

export async function listCloudinaryAssets(cloudinary, base) {
  const out = [];
  for (const type of DELIVERY_TYPES) {
    let next_cursor;
    do {
      const page = await cloudinary.api.resources({
        type,
        resource_type: 'image',
        prefix: `${base}/`,
        max_results: 500,
        next_cursor,
      });
      for (const r of page.resources) {
        out.push({ id: r.public_id, type, bytes: r.bytes, createdAt: r.created_at });
      }
      next_cursor = page.next_cursor;
    } while (next_cursor);
  }
  return out;
}
