/*
 * Reglas puras de subida (spec upload-guardrails): carpeta derivada por el servidor, formatos
 * por propósito y verificación de que una evidencia es un archivo propio.
 */

export const UPLOAD_PURPOSES = ['activity', 'payment-proof'] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/**
 * Formatos permitidos por propósito, en orden alfabético: el cliente los reenvía tal cual y
 * Cloudinary rechaza la firma si cambian. No se lista `jpeg`: Cloudinary guarda los JPEG como
 * `jpg` (y el simulador local hace lo mismo).
 */
export const ALLOWED_FORMATS: Record<UploadPurpose, string> = {
  activity: 'heic,jpg,png,webp',
  'payment-proof': 'heic,jpg,pdf,png,webp',
};

export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

export const FORMAT_MESSAGE =
  'Formato no permitido. Usa JPG, PNG, WEBP o HEIC (PDF solo para comprobantes)';

/** Subcarpeta de `uploads` para los archivos privados del simulador local. */
export const PRIVATE_DIR = '_private';

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const SAFE_BASE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** Carpeta base sin barras al inicio ni al final. Solo letras, números, `_`, `-` y `/`. */
export function normalizeBase(base: string): string {
  const normalized = base.trim().replace(/^\/+|\/+$/g, '');
  // `_private` es la carpeta de los archivos privados del simulador local
  if (!SAFE_BASE.test(normalized) || normalized.toLowerCase().startsWith(PRIVATE_DIR)) {
    throw new Error(
      `CLOUDINARY_FOLDER "${base}" no es válida: usa solo letras, números, "_", "-" y "/"`,
    );
  }
  return normalized;
}

export function folderFor(
  base: string,
  challengeId: string,
  userId: string,
  purpose: UploadPurpose,
): string {
  return `${base}/${challengeId}/${userId}/${purpose}`;
}

export interface ParsedFolder {
  challengeId: string;
  userId: string;
  purpose: UploadPurpose;
}

/** Reconoce solo carpetas derivadas: `<base>/<uuid reto>/<uuid usuario>/<propósito>`. */
export function parseFolder(base: string, folder: string): ParsedFolder | null {
  const match = new RegExp(
    `^${escapeRegExp(base)}/(${UUID})/(${UUID})/(activity|payment-proof)$`,
  ).exec(folder);
  if (!match) return null;
  return { challengeId: match[1], userId: match[2], purpose: match[3] as UploadPurpose };
}

export function allowedExtensions(purpose: UploadPurpose): string[] {
  return ALLOWED_FORMATS[purpose].split(',');
}

export interface OwnershipContext {
  base: string;
  challengeId: string;
  userId: string;
  purpose: UploadPurpose;
  /** Modo Cloudinary: nombre de la cuenta. Sin él se usa el modo local. */
  cloudName?: string;
  /** Modo local: URL pública de la API (PUBLIC_URL), con o sin path. */
  publicBaseUrl: string;
}

const CLOUDINARY_HOST = 'res.cloudinary.com';
/** Segmento de la firma de entrega (`s--…--/`) de un archivo `authenticated`. */
const DELIVERY_SIGNATURE = 's--[A-Za-z0-9_-]+--';

/** Vida de un enlace para abrir un comprobante (spec challenge-finance). */
export const PROOF_LINK_TTL_SECONDS = 300;

export const PHOTO_VISIBILITIES = ['private', 'public'] as const;
export type PhotoVisibility = (typeof PHOTO_VISIBILITIES)[number];

export const PUBLIC_PROOF_MESSAGE = 'Los comprobantes siempre son privados';

export const PHOTO_VARIANTS = ['thumb', 'view'] as const;
export type PhotoVariant = (typeof PHOTO_VARIANTS)[number];

/**
 * Derivadas de una foto: miniatura y tamaño de vista, sin recorte y en JPEG (legible también
 * para un HEIC). La misma cadena se firma al subir y se pide al entregar.
 */
export const PHOTO_EAGER: Record<PhotoVariant, string> = {
  thumb: 'c_limit,h_480,w_480/q_auto/f_jpg',
  view: 'c_limit,h_2000,w_2000/q_auto/f_jpg',
};
/** Valor de `eager` que se firma en una foto privada. */
export const PHOTO_EAGER_LIST = PHOTO_VARIANTS.map((v) => PHOTO_EAGER[v]).join('|');

/** Vida de una miniatura privada; el vencimiento se redondea hacia arriba a este intervalo. */
export const PHOTO_THUMB_TTL_SECONDS = 600;
export const PHOTO_THUMB_BUCKET_SECONDS = 300;
/** Vida del enlace para ver una foto privada en tamaño de vista. */
export const PHOTO_VIEW_TTL_SECONDS = 300;
/** Peticiones por minuto e IP a la ruta de fotos: una cola completa no debe topar con 429. */
export const PHOTO_ROUTE_LIMIT = 600;

/**
 * URL que se guarda de un archivo autenticado (comprobante o foto privada): sin su firma de
 * entrega, así ningún valor guardado abre el archivo por sí solo. Cualquier otra URL se
 * devuelve tal cual.
 */
export function canonicalDeliveryUrl(url: string): string {
  const signed = new RegExp(`^(/[^/]+/image/authenticated/)${DELIVERY_SIGNATURE}/`);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.hostname !== CLOUDINARY_HOST || !signed.test(parsed.pathname)) return url;
  return `https://${CLOUDINARY_HOST}${parsed.pathname.replace(signed, '$1')}`;
}

export type AssetVisibility = 'private' | 'public' | 'external';

export interface AssetStorage {
  /** Modo Cloudinary: nombre de la cuenta. */
  cloudName?: string;
  /** true cuando el simulador local guarda los archivos. */
  local: boolean;
  publicBaseUrl: string;
}

export interface AssetLocation {
  visibility: AssetVisibility;
  /** Dónde está el archivo; null si es externo */
  store: 'cloudinary' | 'local' | null;
  /** Extensión del archivo */
  format: string;
}

/**
 * Cómo está guardado un archivo, según su URL: la privacidad no necesita columna propia porque
 * queda fijada al subir.
 */
export function classifyAssetUrl(url: string, storage: AssetStorage): AssetLocation {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { visibility: 'external', store: null, format: '' };
  }
  const format = /\.([A-Za-z0-9]+)$/.exec(parsed.pathname)?.[1].toLowerCase() ?? '';
  if (storage.cloudName && parsed.hostname === CLOUDINARY_HOST) {
    const own = `/${storage.cloudName}/image/`;
    if (parsed.pathname.startsWith(`${own}authenticated/`)) {
      return { visibility: 'private', store: 'cloudinary', format };
    }
    if (parsed.pathname.startsWith(`${own}upload/`)) {
      return { visibility: 'public', store: 'cloudinary', format };
    }
  }
  if (storage.local) {
    const base = new URL(storage.publicBaseUrl);
    const uploads = `${base.pathname.replace(/\/+$/, '')}/uploads/`;
    if (parsed.origin === base.origin && parsed.pathname.startsWith(uploads)) {
      const hidden = parsed.pathname.startsWith(`${uploads}${PRIVATE_DIR}/`);
      return { visibility: hidden ? 'private' : 'public', store: 'local', format };
    }
  }
  return { visibility: 'external', store: null, format };
}

/**
 * Rutas de `/uploads` que no se sirven de forma estática (los comprobantes y todo lo guardado
 * como privado). Se mira la ruta decodificada y sin distinguir mayúsculas, porque el disco
 * puede no distinguirlas.
 */
export function isPrivateUploadPath(path: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return true;
  }
  const lower = decoded.toLowerCase();
  // Por segmento y no solo al inicio: el servidor estático normaliza `//` y `./`
  return (
    lower.includes('payment-proof') || lower.split(/[\\/]/).some((s) => s.startsWith(PRIVATE_DIR))
  );
}

/**
 * Una evidencia es propia si su id está dentro de la carpeta derivada para el usuario, el reto y
 * el propósito, y su URL es exactamente una de las del archivo con una extensión permitida. Con
 * Cloudinary, una foto admite la entrega pública o la autenticada (con su firma de entrega) y un
 * comprobante solo la autenticada; en modo local, la ruta pública o la privada del simulador.
 */
export function isOwnedAsset(asset: { url: string; publicId: string }, ctx: OwnershipContext): boolean {
  const { url, publicId } = asset;
  const prefix = `${folderFor(ctx.base, ctx.challengeId, ctx.userId, ctx.purpose)}/`;
  if (
    typeof url !== 'string' ||
    typeof publicId !== 'string' ||
    publicId.length > 255 ||
    !publicId.startsWith(prefix) ||
    publicId.length === prefix.length ||
    publicId.includes('..') ||
    publicId.includes('\\')
  ) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.search || parsed.hash) return false;
  const exts = allowedExtensions(ctx.purpose).map(escapeRegExp).join('|');
  const id = escapeRegExp(publicId);

  if (ctx.cloudName) {
    if (parsed.protocol !== 'https:' || parsed.hostname !== CLOUDINARY_HOST || parsed.port) {
      return false;
    }
    const authenticated = `authenticated/${DELIVERY_SIGNATURE}`;
    const delivery = ctx.purpose === 'payment-proof' ? authenticated : `(?:upload|${authenticated})`;
    const path = new RegExp(
      `^/${escapeRegExp(ctx.cloudName)}/image/${delivery}/(v\\d+/)?${id}\\.(${exts})$`,
    );
    return path.test(parsed.pathname);
  }

  let base: URL;
  try {
    base = new URL(ctx.publicBaseUrl);
  } catch {
    return false;
  }
  if (parsed.origin !== base.origin) return false;
  const basePath = base.pathname.replace(/\/+$/, '');
  const path = new RegExp(
    `^${escapeRegExp(basePath)}/uploads/(?:${PRIVATE_DIR}/)?${id}\\.(${exts})$`,
  );
  return path.test(parsed.pathname);
}
