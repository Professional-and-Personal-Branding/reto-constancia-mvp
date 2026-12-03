import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { promises as fs } from 'fs';
import { basename, dirname, extname, join, resolve, sep } from 'path';
import { Readable } from 'stream';

import { PrismaService } from '../prisma/prisma.service';
import {
  ALLOWED_FORMATS,
  allowedExtensions,
  AssetLocation,
  canonicalDeliveryUrl,
  classifyAssetUrl,
  DEFAULT_MAX_BYTES,
  folderFor,
  FORMAT_MESSAGE,
  isOwnedAsset,
  normalizeBase,
  parseFolder,
  ParsedFolder,
  PHOTO_EAGER,
  PHOTO_EAGER_LIST,
  PHOTO_THUMB_BUCKET_SECONDS,
  PHOTO_THUMB_TTL_SECONDS,
  PHOTO_VARIANTS,
  PHOTO_VIEW_TTL_SECONDS,
  PhotoVariant,
  PhotoVisibility,
  PRIVATE_DIR,
  PROOF_LINK_TTL_SECONDS,
  PUBLIC_PROOF_MESSAGE,
  UploadPurpose,
} from './upload-policy';

export interface CloudinarySignature {
  signature: string;
  timestamp: number;
  apiKey: string;
  cloudName: string;
  folder: string;
  uploadUrl: string;
  /** Formatos firmados: el cliente debe reenviarlos tal cual en `allowed_formats`. */
  allowedFormats: string;
  /** Tamaño máximo que el cliente valida antes de subir. */
  maxBytes: number;
  /** true cuando el backend simula Cloudinary guardando en disco (modo local/dev). */
  local?: boolean;
  /** Solo archivos privados: tipo de entrega firmado; el cliente lo reenvía tal cual en `type`. */
  type?: 'authenticated';
  /** Solo fotos privadas: derivadas firmadas; el cliente las reenvía tal cual en `eager`. */
  eager?: string;
}

/** Enlace para ver una foto en tamaño de vista; `expiresAt` es null si no vence. */
export type PhotoAccess = ProofAccess;

export interface PrivatePhotoFile {
  content: Buffer | Readable;
  contentType: string;
  /** Segundos que le quedan al enlace */
  maxAge: number;
}

/** Datos de una foto guardada de los que salen sus enlaces. */
export interface StoredPhoto {
  url: string;
  cloudinaryId: string;
}

/** Enlace para abrir un comprobante; `expiresAt` es null cuando el archivo ya era público. */
export interface ProofAccess {
  url: string;
  expiresAt: string | null;
}

export interface LocalProofFile {
  content: Buffer;
  contentType: string;
}

const LOCAL_LINK_MESSAGE = 'Enlace vencido o no válido';
const PHOTO_NOT_FOUND_MESSAGE = 'Foto no encontrada';
const PHOTO_UNAVAILABLE_MESSAGE = 'No se pudo cargar la foto';
const PHOTO_FETCH_TIMEOUT_MS = 30_000;

const CONTENT_TYPES: Record<string, string> = {
  '.heic': 'image/heic',
  '.jpg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export type DeleteOutcome = 'deleted' | 'not_found';

export interface EvidenceOwner {
  challengeId: string;
  userId: string;
  purpose: UploadPurpose;
}

const OWNERSHIP_MESSAGE: Record<UploadPurpose, string> = {
  activity: 'La foto debe subirse desde la plataforma',
  'payment-proof': 'El comprobante debe subirse desde la plataforma',
};

export interface LocalUploadResult {
  secure_url: string;
  public_id: string;
}

@Injectable()
export class UploadService implements OnModuleInit {
  private readonly logger = new Logger(UploadService.name);
  private baseFolder!: string;
  private localMode = false;
  private publicBaseUrl!: string;
  private apiPrefix!: string;
  private cloudName?: string;
  private maxBytes = DEFAULT_MAX_BYTES;
  /** Carpeta física donde se guardan los archivos en modo local. */
  private readonly uploadsDir = join(process.cwd(), 'uploads');
  /** Firma los enlaces propios (comprobantes locales y fotos): nueva en cada arranque. */
  private readonly localLinkKey = randomBytes(32);

  constructor(
    private readonly config: ConfigService,
    // Opcional para las pruebas que no tocan la base; en la app siempre lo inyecta Nest
    private readonly prisma?: PrismaService,
  ) {}

  onModuleInit(): void {
    const cloud = this.config.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.config.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.config.get<string>('CLOUDINARY_API_SECRET');
    this.baseFolder = normalizeBase(
      this.config.get<string>('CLOUDINARY_FOLDER') || 'reto-constancia',
    );
    const maxBytes = Number(this.config.get<string>('UPLOAD_MAX_BYTES'));
    if (Number.isInteger(maxBytes) && maxBytes > 0) this.maxBytes = maxBytes;
    this.apiPrefix = this.config.get<string>('API_PREFIX', 'api');
    const port = this.config.get<number>('PORT', 3000);
    this.publicBaseUrl =
      this.config.get<string>('PUBLIC_URL') ?? `http://localhost:${port}`;

    if (!cloud || !apiKey || !apiSecret) {
      // En producción el simulador local queda deshabilitado: dejaría /upload/local
      // aceptando archivos en un servidor público y los archivos no sobrevivirían al redeploy.
      if (this.config.get<string>('NODE_ENV') === 'production') {
        this.localMode = false;
        this.logger.error(
          'Cloudinary NO está configurado en producción: la subida de archivos queda deshabilitada. ' +
            'Define CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET.',
        );
        return;
      }
      this.localMode = true;
      this.logger.warn(
        'Cloudinary no está configurado: usando almacenamiento LOCAL en /uploads (modo dev).',
      );
      return;
    }

    this.cloudName = cloud;
    cloudinary.config({
      cloud_name: cloud,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    this.logger.log(`Cloudinary configurado en folder ${this.baseFolder}`);
  }

  get isLocalMode(): boolean {
    return this.localMode;
  }

  get maxUploadBytes(): number {
    return this.maxBytes;
  }

  /**
   * Firma una subida directa para un reto, un participante y un propósito (spec
   * upload-guardrails). La carpeta la decide el servidor y los formatos van firmados.
   * - Con Cloudinary configurado: firma real hacia la API de Cloudinary.
   * - Sin Cloudinary (dev): apunta al endpoint local que simula el upload.
   */
  signUpload(
    challengeId: string,
    userId: string,
    purpose: UploadPurpose,
    visibility: PhotoVisibility = 'private',
  ): CloudinarySignature {
    if (purpose === 'payment-proof' && visibility !== 'private') {
      throw new BadRequestException(PUBLIC_PROOF_MESSAGE);
    }
    const timestamp = Math.round(Date.now() / 1000);
    const folder = folderFor(this.baseFolder, challengeId, userId, purpose);
    const allowedFormats = ALLOWED_FORMATS[purpose];
    // Lo privado se guarda con entrega autenticada (spec upload-guardrails); una foto privada
    // además genera sus derivadas al subir, porque después no se pueden crear
    const delivery: { type?: 'authenticated'; eager?: string } =
      visibility === 'public'
        ? {}
        : {
            ...(purpose === 'activity' && { eager: PHOTO_EAGER_LIST }),
            type: 'authenticated',
          };

    if (this.localMode) {
      return {
        signature: 'local',
        timestamp,
        apiKey: 'local',
        cloudName: 'local',
        folder,
        uploadUrl: `${this.publicBaseUrl}/${this.apiPrefix}/upload/local`,
        allowedFormats,
        maxBytes: this.maxBytes,
        local: true,
        ...delivery,
      };
    }

    const apiSecret = this.config.getOrThrow<string>('CLOUDINARY_API_SECRET');
    const apiKey = this.config.getOrThrow<string>('CLOUDINARY_API_KEY');
    const cloudName = this.config.getOrThrow<string>('CLOUDINARY_CLOUD_NAME');

    // Para firmar, los parámetros deben estar ordenados alfabéticamente.
    const signature = cloudinary.utils.api_sign_request(
      { allowed_formats: allowedFormats, folder, timestamp, ...delivery },
      apiSecret,
    );

    return {
      signature,
      timestamp,
      apiKey,
      cloudName,
      folder,
      // Siempre image: un PDF subido así se guarda como imagen y lo protege allowed_formats
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      allowedFormats,
      maxBytes: this.maxBytes,
      ...delivery,
    };
  }

  /**
   * Enlace para abrir un comprobante ya autorizado (spec challenge-finance). Un archivo
   * autenticado recibe una URL firmada que vence; el simulador local, un enlace propio con la
   * misma vida; un comprobante público anterior o una URL externa se devuelven tal cual.
   */
  proofAccess(storedUrl: string, publicId: string | null): ProofAccess {
    const { visibility, store, format } = this.classify(storedUrl);
    // En modo local todo comprobante se abre con enlace firmado: la ruta estática no lo sirve
    const protectedFile = store === 'local' || (store === 'cloudinary' && visibility === 'private');
    if (!publicId || !protectedFile) {
      return { url: storedUrl, expiresAt: null };
    }

    const exp = Math.floor(Date.now() / 1000) + PROOF_LINK_TTL_SECONDS;
    const expiresAt = new Date(exp * 1000).toISOString();
    if (store === 'cloudinary') {
      // Se calcula aquí con el API secret: no cuesta ninguna llamada a Cloudinary
      const url = cloudinary.utils.private_download_url(publicId, format, {
        type: 'authenticated',
        resource_type: 'image',
        expires_at: exp,
      });
      return { url, expiresAt };
    }
    const query = new URLSearchParams({
      id: publicId,
      exp: String(exp),
      sig: this.localSignature(publicId, String(exp)).toString('hex'),
    });
    const base = this.publicBaseUrl.replace(/\/+$/, '');
    return { url: `${base}/${this.apiPrefix}/upload/local/file?${query}`, expiresAt };
  }

  private classify(url: string): AssetLocation {
    return classifyAssetUrl(url, {
      cloudName: this.localMode ? undefined : this.cloudName,
      local: this.localMode,
      publicBaseUrl: this.publicBaseUrl,
    });
  }

  /** URL que se guarda de un archivo autenticado: sin su firma de entrega. */
  canonicalUrl(url: string): string {
    return canonicalDeliveryUrl(url);
  }

  /** Privacidad y miniatura de una foto para las respuestas (spec activity-photo-access). */
  photoLinks(photo: StoredPhoto): { isPrivate: boolean; thumbUrl: string } {
    const { visibility, store } = this.classify(photo.url);
    const isPrivate = visibility === 'private';
    // Una foto importada o externa conserva su URL
    if (!this.isManagedId(photo.cloudinaryId)) return { isPrivate, thumbUrl: photo.url };
    if (isPrivate) {
      // Vencimiento redondeado hacia arriba: las lecturas seguidas reutilizan la caché
      const earliest = Math.floor(Date.now() / 1000) + PHOTO_THUMB_TTL_SECONDS;
      const exp = Math.ceil(earliest / PHOTO_THUMB_BUCKET_SECONDS) * PHOTO_THUMB_BUCKET_SECONDS;
      return { isPrivate, thumbUrl: this.photoUrl(photo.cloudinaryId, 'thumb', exp) };
    }
    return {
      isPrivate,
      thumbUrl:
        store === 'cloudinary' ? this.publicDerivative(photo.cloudinaryId, 'thumb') : photo.url,
    };
  }

  /** Enlace en tamaño de vista de una foto ya autorizada (spec activity-photo-access). */
  photoAccess(photo: StoredPhoto): PhotoAccess {
    const { visibility, store } = this.classify(photo.url);
    if (!this.isManagedId(photo.cloudinaryId)) return { url: photo.url, expiresAt: null };
    if (visibility === 'private') {
      const exp = Math.floor(Date.now() / 1000) + PHOTO_VIEW_TTL_SECONDS;
      return {
        url: this.photoUrl(photo.cloudinaryId, 'view', exp),
        expiresAt: new Date(exp * 1000).toISOString(),
      };
    }
    const url =
      store === 'cloudinary' ? this.publicDerivative(photo.cloudinaryId, 'view') : photo.url;
    return { url, expiresAt: null };
  }

  /** URL pública (permanente) de una derivada de una foto no privada. */
  private publicDerivative(publicId: string, variant: PhotoVariant): string {
    return cloudinary.url(publicId, {
      type: 'upload',
      resource_type: 'image',
      secure: true,
      raw_transformation: PHOTO_EAGER[variant],
      analytics: false,
    });
  }

  /** Enlace propio, firmado y con vencimiento, a la ruta de fotos privadas. */
  private photoUrl(publicId: string, variant: PhotoVariant, exp: number): string {
    const query = new URLSearchParams({
      id: publicId,
      variant,
      exp: String(exp),
      sig: this.photoSignature(publicId, variant, String(exp)).toString('hex'),
    });
    const base = this.publicBaseUrl.replace(/\/+$/, '');
    return `${base}/${this.apiPrefix}/upload/photo?${query}`;
  }

  /** El prefijo `photo` separa estas firmas de las de comprobantes. */
  private photoSignature(publicId: string, variant: string, exp: string): Buffer {
    return createHmac('sha256', this.localLinkKey)
      .update(`photo\n${publicId}\n${variant}\n${exp}`)
      .digest();
  }

  /**
   * Foto privada de un enlace vigente. Con Cloudinary la API pide la derivada con una URL de
   * entrega firmada que nunca sale del servidor (esas URL no vencen).
   */
  async readPrivatePhoto(
    id: unknown,
    variant: unknown,
    exp: unknown,
    sig: unknown,
  ): Promise<PrivatePhotoFile> {
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof id !== 'string' ||
      typeof variant !== 'string' ||
      typeof exp !== 'string' ||
      typeof sig !== 'string' ||
      !(PHOTO_VARIANTS as readonly string[]).includes(variant) ||
      !/^\d+$/.test(exp) ||
      !/^[0-9a-f]{64}$/.test(sig) ||
      !timingSafeEqual(Buffer.from(sig, 'hex'), this.photoSignature(id, variant, exp)) ||
      Number(exp) < now ||
      !this.isManagedId(id)
    ) {
      throw new ForbiddenException(LOCAL_LINK_MESSAGE);
    }
    const maxAge = Number(exp) - now;

    if (this.localMode) {
      const path = await this.findLocalFile(id, [PRIVATE_DIR]);
      if (!path) throw new NotFoundException(PHOTO_NOT_FOUND_MESSAGE);
      return {
        content: await fs.readFile(path),
        contentType: CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
        maxAge,
      };
    }
    if (!this.cloudName) throw new NotFoundException(PHOTO_NOT_FOUND_MESSAGE);

    const url = cloudinary.url(id, {
      type: 'authenticated',
      resource_type: 'image',
      secure: true,
      sign_url: true,
      raw_transformation: PHOTO_EAGER[variant as PhotoVariant],
      analytics: false,
    });
    let res: Awaited<ReturnType<typeof fetch>>;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(PHOTO_FETCH_TIMEOUT_MS) });
    } catch (e) {
      // Solo el motivo: la URL firmada abriría la foto para siempre
      this.logger.warn(`No se pudo pedir la foto ${id}: ${(e as Error)?.name ?? 'error'}`);
      throw new BadGatewayException(PHOTO_UNAVAILABLE_MESSAGE);
    }
    if (res.status === 404) throw new NotFoundException(PHOTO_NOT_FOUND_MESSAGE);
    if (!res.ok || !res.body) {
      this.logger.warn(`No se pudo pedir la foto ${id}: respuesta ${res.status}`);
      throw new BadGatewayException(PHOTO_UNAVAILABLE_MESSAGE);
    }
    return {
      content: Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
      contentType: res.headers.get('content-type') ?? 'image/jpeg',
      maxAge,
    };
  }

  private localSignature(publicId: string, exp: string): Buffer {
    return createHmac('sha256', this.localLinkKey).update(`${publicId}\n${exp}`).digest();
  }

  /** Sirve un enlace local de comprobante: solo en modo local, firmado y sin vencer. */
  async readLocalProof(id: unknown, exp: unknown, sig: unknown): Promise<LocalProofFile> {
    if (!this.localMode) throw new NotFoundException();
    if (
      typeof id !== 'string' ||
      typeof exp !== 'string' ||
      typeof sig !== 'string' ||
      !/^\d+$/.test(exp) ||
      !/^[0-9a-f]{64}$/.test(sig) ||
      !timingSafeEqual(Buffer.from(sig, 'hex'), this.localSignature(id, exp)) ||
      Number(exp) < Math.floor(Date.now() / 1000)
    ) {
      throw new ForbiddenException(LOCAL_LINK_MESSAGE);
    }
    const path = await this.findLocalFile(id);
    if (!path) throw new NotFoundException('Archivo no encontrado');
    return {
      content: await fs.readFile(path),
      contentType: CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
    };
  }

  /**
   * Archivo local de un id (con cualquier extensión), buscado entre los privados y los públicos,
   * sin salir nunca de la carpeta de subidas.
   */
  private async findLocalFile(
    publicId: string,
    areas: string[] = [PRIVATE_DIR, ''],
  ): Promise<string | null> {
    for (const area of areas) {
      const file = await this.findInDir(resolve(this.uploadsDir, area), publicId);
      if (file) return file;
    }
    return null;
  }

  private async findInDir(root: string, publicId: string): Promise<string | null> {
    const dir = resolve(root, dirname(publicId));
    if (dir !== root && !dir.startsWith(root + sep)) {
      throw new Error(`Ruta fuera de la carpeta de subidas: ${publicId}`);
    }
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
    const prefix = `${basename(publicId)}.`;
    const file = entries.find((f) => f.startsWith(prefix));
    return file ? join(dir, file) : null;
  }

  /** Lanza 400 si la evidencia no es un archivo propio del participante (spec upload-guardrails). */
  assertOwnedAsset(asset: { url: string; publicId: string }, owner: EvidenceOwner): void {
    const owned = isOwnedAsset(asset, {
      base: this.baseFolder,
      ...owner,
      cloudName: this.localMode ? undefined : this.cloudName,
      publicBaseUrl: this.publicBaseUrl,
    });
    if (!owned) throw new BadRequestException(OWNERSHIP_MESSAGE[owner.purpose]);
  }

  /**
   * Valida la carpeta de una subida local: solo carpetas derivadas y del propio usuario.
   * La participación la verifica el controlador con la regla del propósito.
   */
  parseLocalFolder(folder: string | undefined, userId: string): ParsedFolder {
    const parsed = folder ? parseFolder(this.baseFolder, folder) : null;
    if (!parsed) throw new BadRequestException('Carpeta de subida no válida');
    if (parsed.userId !== userId) {
      throw new ForbiddenException('No puedes subir archivos a la carpeta de otro usuario');
    }
    return parsed;
  }

  /**
   * Guarda un archivo en disco y devuelve una respuesta con el mismo shape
   * que Cloudinary ({ secure_url, public_id }). Solo en modo local/dev.
   */
  async saveLocal(
    file: Express.Multer.File,
    folder: string,
    purpose: UploadPurpose,
    type?: string,
  ): Promise<LocalUploadResult> {
    let ext = (extname(file.originalname) || this.extFromMime(file.mimetype)).toLowerCase();
    // Igual que Cloudinary: los JPEG se guardan como jpg
    if (ext === '.jpeg') ext = '.jpg';
    if (!allowedExtensions(purpose).includes(ext.replace('.', ''))) {
      throw new BadRequestException(FORMAT_MESSAGE);
    }

    const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '_');
    // Como en Cloudinary, `authenticated` es privado: se guarda aparte y no se sirve estático
    const area = type === 'authenticated' ? `${PRIVATE_DIR}/` : '';
    const targetDir = join(this.uploadsDir, area, safeFolder);
    await fs.mkdir(targetDir, { recursive: true });

    const id = randomUUID();
    const fileName = `${id}${ext}`;
    await fs.writeFile(join(targetDir, fileName), file.buffer);

    const publicId = `${safeFolder}/${id}`;
    const base = this.publicBaseUrl.replace(/\/+$/, '');
    const secureUrl = `${base}/uploads/${area}${safeFolder}/${fileName}`;
    return { secure_url: secureUrl, public_id: publicId };
  }

  private extFromMime(mime?: string): string {
    switch (mime) {
      case 'image/png':
        return '.png';
      case 'image/jpeg':
        return '.jpg';
      case 'image/webp':
        return '.webp';
      case 'image/heic':
        return '.heic';
      case 'image/gif':
        return '.gif';
      case 'application/pdf':
        return '.pdf';
      default:
        return '';
    }
  }

  /**
   * Borra un archivo guardado (spec upload-guardrails): 'deleted' si existía, 'not_found' si no;
   * cualquier otro resultado lanza. En modo local busca el archivo del id con su extensión y
   * nunca sale de la carpeta de subidas.
   */
  async deleteAsset(publicId: string): Promise<DeleteOutcome> {
    if (this.localMode) {
      const path = await this.findLocalFile(publicId);
      if (!path) return 'not_found';
      await fs.rm(path);
      return 'deleted';
    }
    // Primero como autenticado (comprobantes y fotos privadas) y, si no está, como público
    for (const type of ['authenticated', 'upload'] as const) {
      // Los PDF de comprobantes también se suben como image (spec upload-guardrails)
      const res = (await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        type,
        invalidate: true,
      })) as { result?: string };
      if (res?.result === 'ok') return 'deleted';
      if (res?.result !== 'not found') {
        throw new Error(`destroy respondió ${res?.result ?? 'sin resultado'}`);
      }
    }
    return 'not_found';
  }

  /** Solo archivos subidos por la plataforma: nunca las fotos importadas (import/...). */
  isManagedId(publicId: string): boolean {
    return publicId.startsWith(`${this.baseFolder}/`) && !publicId.includes('..');
  }

  /** Borrar comprobantes reemplazados exige activarlo (evidencia financiera, spec challenge-finance). */
  get deleteReplacedProofs(): boolean {
    return this.config.get<string>('UPLOAD_DELETE_REPLACED_PROOFS') === 'true';
  }

  /**
   * Libera archivos que ya nadie usa, después de que el cambio en la base se confirmó. Nunca
   * lanza ni bloquea al usuario: el llamador no la espera. Omite los ids que otra foto o un
   * comprobante siguen usando, y registra los fallos solo con el id (sin datos personales).
   */
  async deleteAssetsLater(publicIds: string[]): Promise<void> {
    const prisma = this.prisma;
    const ids = [...new Set(publicIds.filter((id) => !!id && this.isManagedId(id)))];
    if (!prisma || ids.length === 0) return;

    const outcomes = await Promise.allSettled(
      ids.map(async (id): Promise<DeleteOutcome | 'referenced'> => {
        const [photos, proofs] = await Promise.all([
          prisma.activityPhoto.count({ where: { cloudinaryId: id } }),
          prisma.challengeParticipant.count({ where: { paymentProofCloudinaryId: id } }),
        ]);
        if (photos + proofs > 0) return 'referenced';
        return this.deleteAsset(id);
      }),
    );
    outcomes.forEach((outcome, i) => {
      if (outcome.status === 'rejected') {
        this.logger.warn(`No se pudo borrar el archivo ${ids[i]}: ${(outcome.reason as Error)?.message ?? outcome.reason}`);
      } else if (outcome.value === 'referenced') {
        this.logger.debug(`Archivo ${ids[i]} conservado: todavía está en uso`);
      } else if (outcome.value === 'not_found') {
        this.logger.debug(`Archivo ${ids[i]} ya no existía`);
      }
    });
  }
}
