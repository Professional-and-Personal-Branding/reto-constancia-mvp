import type { CloudinarySignature } from './types';

/**
 * Campos firmados que se envían junto al archivo, tal cual llegaron: si alguno cambia, Cloudinary
 * rechaza la firma. `type` y `eager` solo viajan cuando la firma los trae (archivos privados).
 */
export function signedUploadFields(sig: CloudinarySignature): [string, string][] {
  const fields: [string, string][] = [
    ['api_key', sig.apiKey],
    ['timestamp', String(sig.timestamp)],
    ['signature', sig.signature],
    ['folder', sig.folder],
    ['allowed_formats', sig.allowedFormats],
  ];
  if (sig.type) fields.push(['type', sig.type]);
  if (sig.eager) fields.push(['eager', sig.eager]);
  return fields;
}
