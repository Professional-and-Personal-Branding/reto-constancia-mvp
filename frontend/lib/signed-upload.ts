import type { CloudinarySignature } from './types';

/**
 * Campos firmados que se envían junto al archivo, tal cual llegaron: si alguno cambia, Cloudinary
 * rechaza la firma. `type` solo viaja cuando la firma lo trae (comprobantes).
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
  return fields;
}
