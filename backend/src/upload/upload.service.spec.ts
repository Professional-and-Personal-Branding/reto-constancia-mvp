import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { promises as fs } from 'fs';
import { Readable } from 'stream';

import { UploadService } from './upload.service';

function config(env: Record<string, string | undefined>): ConfigService {
  return {
    get: (key: string, fallback?: unknown) => env[key] ?? fallback,
    getOrThrow: (key: string) => {
      if (env[key] === undefined) throw new Error(`falta ${key}`);
      return env[key];
    },
  } as unknown as ConfigService;
}

const cloudinaryEnv = {
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'secret',
};

describe('UploadService: modo local vs Cloudinary', () => {
  it('sin Cloudinary en desarrollo activa el simulador local', () => {
    const svc = new UploadService(config({}));
    svc.onModuleInit();
    expect(svc.isLocalMode).toBe(true);
  });

  it('sin Cloudinary en producción NO activa el simulador local', () => {
    const svc = new UploadService(config({ NODE_ENV: 'production' }));
    svc.onModuleInit();
    // Si se activara, /upload/local quedaría aceptando archivos en producción
    expect(svc.isLocalMode).toBe(false);
  });

  it('con Cloudinary configurado nunca usa el modo local', () => {
    for (const nodeEnv of [undefined, 'production']) {
      const svc = new UploadService(config({ ...cloudinaryEnv, NODE_ENV: nodeEnv }));
      svc.onModuleInit();
      expect(svc.isLocalMode).toBe(false);
    }
  });
});

describe('UploadService: firma ligada al reto, al usuario y al propósito', () => {
  const CH = '11111111-1111-4111-8111-111111111111';
  const ANA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  it('una foto pública firma allowed_formats, folder y timestamp, y sube siempre como image', () => {
    const svc = new UploadService(config(cloudinaryEnv));
    svc.onModuleInit();
    const sig = svc.signUpload(CH, ANA, 'activity', 'public');
    expect(sig).not.toHaveProperty('type');
    expect(sig).not.toHaveProperty('eager');
    expect(sig.folder).toBe(`reto-constancia/${CH}/${ANA}/activity`);
    expect(sig.allowedFormats).toBe('heic,jpg,png,webp');
    expect(sig.maxBytes).toBe(10 * 1024 * 1024);
    expect(sig.uploadUrl).toBe('https://api.cloudinary.com/v1_1/demo/image/upload');
    expect(sig.signature).toBe(
      cloudinary.utils.api_sign_request(
        { allowed_formats: sig.allowedFormats, folder: sig.folder, timestamp: sig.timestamp },
        'secret',
      ),
    );
  });

  const EAGER = 'c_limit,h_480,w_480/q_auto/f_jpg|c_limit,h_2000,w_2000/q_auto/f_jpg';

  it('una foto privada (por defecto) firma además eager y type=authenticated, y los devuelve', () => {
    const svc = new UploadService(config(cloudinaryEnv));
    svc.onModuleInit();
    for (const sig of [svc.signUpload(CH, ANA, 'activity'), svc.signUpload(CH, ANA, 'activity', 'private')]) {
      expect(sig.folder).toBe(`reto-constancia/${CH}/${ANA}/activity`);
      expect(sig).toMatchObject({ type: 'authenticated', eager: EAGER });
      expect(sig.signature).toBe(
        cloudinary.utils.api_sign_request(
          {
            allowed_formats: sig.allowedFormats,
            eager: EAGER,
            folder: sig.folder,
            timestamp: sig.timestamp,
            type: 'authenticated',
          },
          'secret',
        ),
      );
    }
    const dev = new UploadService(config({}));
    dev.onModuleInit();
    expect(dev.signUpload(CH, ANA, 'activity')).toMatchObject({ type: 'authenticated', eager: EAGER });
    expect(dev.signUpload(CH, ANA, 'activity', 'public')).not.toHaveProperty('type');
    expect(dev.signUpload(CH, ANA, 'activity', 'public')).not.toHaveProperty('eager');
  });

  it('un comprobante público responde 400', () => {
    for (const env of [cloudinaryEnv, {}]) {
      const svc = new UploadService(config(env));
      svc.onModuleInit();
      expect(() => svc.signUpload(CH, ANA, 'payment-proof', 'public')).toThrow(
        'Los comprobantes siempre son privados',
      );
    }
  });

  it('el comprobante firma también type=authenticated y lo devuelve, sin eager', () => {
    const svc = new UploadService(config(cloudinaryEnv));
    svc.onModuleInit();
    const sig = svc.signUpload(CH, ANA, 'payment-proof');
    expect(sig.type).toBe('authenticated');
    expect(sig.uploadUrl).toBe('https://api.cloudinary.com/v1_1/demo/image/upload');
    expect(sig.signature).toBe(
      cloudinary.utils.api_sign_request(
        { allowed_formats: sig.allowedFormats, folder: sig.folder, timestamp: sig.timestamp, type: 'authenticated' },
        'secret',
      ),
    );
    expect(sig).not.toHaveProperty('eager');

    const dev = new UploadService(config({}));
    dev.onModuleInit();
    expect(dev.signUpload(CH, ANA, 'payment-proof').type).toBe('authenticated');
    expect(dev.signUpload(CH, ANA, 'payment-proof')).not.toHaveProperty('eager');
  });

  it('el comprobante acepta PDF y respeta UPLOAD_MAX_BYTES', () => {
    const svc = new UploadService(config({ UPLOAD_MAX_BYTES: '5000' }));
    svc.onModuleInit();
    const sig = svc.signUpload(CH, ANA, 'payment-proof');
    expect(sig).toMatchObject({ local: true, allowedFormats: 'heic,jpg,pdf,png,webp', maxBytes: 5000 });
    expect(sig.folder.endsWith(`/${ANA}/payment-proof`)).toBe(true);
  });

  it('el simulador solo acepta carpetas derivadas del propio usuario', () => {
    const svc = new UploadService(config({}));
    svc.onModuleInit();
    expect(() => svc.parseLocalFolder('reto-constancia/2026-05', ANA)).toThrow('Carpeta de subida no válida');
    expect(() => svc.parseLocalFolder(undefined, ANA)).toThrow(BadRequestException);
    const other = '22222222-2222-4222-8222-222222222222';
    expect(() => svc.parseLocalFolder(`reto-constancia/${CH}/${other}/activity`, ANA)).toThrow(ForbiddenException);
    expect(svc.parseLocalFolder(`reto-constancia/${CH}/${ANA}/activity`, ANA)).toEqual({ challengeId: CH, userId: ANA, purpose: 'activity' });
  });

  describe('saveLocal', () => {
    beforeEach(() => {
      jest.spyOn(fs, 'mkdir').mockResolvedValue(undefined);
      jest.spyOn(fs, 'writeFile').mockResolvedValue(undefined);
    });
    afterEach(() => jest.restoreAllMocks());
    const file = (originalname: string, mimetype: string) =>
      ({ originalname, mimetype, buffer: Buffer.from('x') }) as Express.Multer.File;

    it('rechaza un formato no permitido para el propósito', async () => {
      const svc = new UploadService(config({}));
      svc.onModuleInit();
      const folder = `reto-constancia/${CH}/${ANA}/activity`;
      await expect(svc.saveLocal(file('a.gif', 'image/gif'), folder, 'activity')).rejects.toThrow('Formato no permitido');
      await expect(svc.saveLocal(file('a.pdf', 'application/pdf'), folder, 'activity')).rejects.toThrow(BadRequestException);
    });

    it('guarda los JPEG como jpg, igual que Cloudinary', async () => {
      const svc = new UploadService(config({}));
      svc.onModuleInit();
      const folder = `reto-constancia/${CH}/${ANA}/activity`;
      const saved = await svc.saveLocal(file('foto.JPEG', 'image/jpeg'), folder, 'activity');
      expect(saved.secure_url).toMatch(new RegExp(`^http://localhost:3000/uploads/${folder}/[0-9a-f-]+[.]jpg$`));
      expect(saved.public_id.startsWith(`${folder}/`)).toBe(true);
    });

    it('type=authenticated guarda en _private y devuelve la ruta privada; sin él, la pública', async () => {
      const svc = new UploadService(config({}));
      svc.onModuleInit();
      const folder = `reto-constancia/${CH}/${ANA}/activity`;
      const saved = await svc.saveLocal(file('a.png', 'image/png'), folder, 'activity', 'authenticated');
      expect(saved.secure_url.startsWith(`http://localhost:3000/uploads/_private/${folder}/`)).toBe(true);
      expect(saved.public_id.startsWith(`${folder}/`)).toBe(true);
      const written = String(jest.mocked(fs.writeFile).mock.calls[0][0]).replace(/\\/g, '/');
      expect(written).toContain(`/uploads/_private/${folder}/`);
      const open = await svc.saveLocal(file('a.png', 'image/png'), folder, 'activity', 'upload');
      expect(open.secure_url).not.toContain('_private');
    });

    it('el comprobante admite PDF', async () => {
      const svc = new UploadService(config({}));
      svc.onModuleInit();
      const folder = `reto-constancia/${CH}/${ANA}/payment-proof`;
      const saved = await svc.saveLocal(file('recibo.pdf', 'application/pdf'), folder, 'payment-proof');
      expect(saved.secure_url.endsWith('.pdf')).toBe(true);
    });
  });
});

describe('UploadService: acceso a un comprobante (private-payment-proofs)', () => {
  const PROOF = 'reto-constancia/11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/payment-proof/recibo';
  const STORED = `https://res.cloudinary.com/demo/image/authenticated/v1/${PROOF}.pdf`;
  const NOW = new Date('2026-12-03T10:00:00Z').getTime();
  const nowSeconds = NOW / 1000;

  function build(env: Record<string, string | undefined>) {
    const svc = new UploadService(config(env));
    svc.onModuleInit();
    return svc;
  }
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => jest.restoreAllMocks());

  it('un autenticado recibe una descarga firmada de 5 minutos, nunca la URL guardada', () => {
    const download = jest.spyOn(cloudinary.utils, 'private_download_url');
    const access = build(cloudinaryEnv).proofAccess(STORED, PROOF);
    expect(download).toHaveBeenCalledWith(PROOF, 'pdf', {
      type: 'authenticated',
      resource_type: 'image',
      expires_at: nowSeconds + 300,
    });
    expect(access.expiresAt).toBe('2026-12-03T10:05:00.000Z');
    expect(access.url).not.toBe(STORED);
    const url = new URL(access.url);
    expect(url.hostname).toBe('api.cloudinary.com');
    expect(url.searchParams.get('type')).toBe('authenticated');
    expect(url.searchParams.get('expires_at')).toBe(String(nowSeconds + 300));
    expect(url.searchParams.get('attachment')).toBeNull();
    expect(access.url).not.toContain('secret');
  });

  it('un público anterior o una URL externa se devuelven tal cual y sin vencimiento', () => {
    const svc = build(cloudinaryEnv);
    for (const url of [`https://res.cloudinary.com/demo/image/upload/v1/${PROOF}.pdf`, 'https://placehold.co/600x400.png']) {
      expect(svc.proofAccess(url, PROOF)).toEqual({ url, expiresAt: null });
    }
  });

  describe('enlace local', () => {
    const stored = `http://localhost:3000/uploads/${PROOF}.pdf`;
    const parts = (svc: UploadService) => {
      const access = svc.proofAccess(stored, PROOF);
      return { access, query: new URL(access.url).searchParams, url: new URL(access.url) };
    };
    const read = (svc: UploadService, query: URLSearchParams) =>
      svc.readLocalProof(query.get('id'), query.get('exp'), query.get('sig'));
    beforeEach(() => {
      jest.spyOn(fs, 'readdir').mockResolvedValue(['recibo.pdf'] as never);
      jest.spyOn(fs, 'readFile').mockResolvedValue(Buffer.from('pdf') as never);
    });

    it('firma el archivo propio y lo sirve con su tipo de contenido', async () => {
      const svc = build({});
      const { access, query, url } = parts(svc);
      expect(url.pathname).toBe('/api/upload/local/file');
      expect(query.get('id')).toBe(PROOF);
      expect(query.get('exp')).toBe(String(nowSeconds + 300));
      expect(access.expiresAt).toBe('2026-12-03T10:05:00.000Z');
      await expect(read(svc, query)).resolves.toEqual({ content: Buffer.from('pdf'), contentType: 'application/pdf' });
    });

    it('vencido o alterado responde 403 Enlace vencido o no válido', async () => {
      const svc = build({});
      const { query } = parts(svc);
      const id = query.get('id')!;
      const exp = query.get('exp')!;
      const sig = query.get('sig')!;
      const flipped = `${sig.startsWith('0') ? '1' : '0'}${sig.slice(1)}`;
      for (const [a, b, c] of [
        [id, exp, flipped],
        [id, String(Number(exp) + 60), sig],
        [`${id}2`, exp, sig],
        [id, exp, 'abc'],
        [id, exp, undefined],
        [undefined, undefined, undefined],
      ]) {
        await expect(svc.readLocalProof(a, b, c)).rejects.toThrow('Enlace vencido o no válido');
      }
      jest.spyOn(Date, 'now').mockReturnValue(NOW + 301_000);
      await expect(read(svc, query)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('la clave es propia de cada arranque: otro proceso no acepta el enlace', async () => {
      const { query } = parts(build({}));
      await expect(read(build({}), query)).rejects.toThrow('Enlace vencido o no válido');
    });

    it('un archivo que ya no está responde 404 y nunca se sale de la carpeta de subidas', async () => {
      const svc = build({});
      jest.spyOn(fs, 'readdir').mockResolvedValueOnce([] as never).mockResolvedValueOnce([] as never);
      await expect(read(svc, parts(svc).query)).rejects.toBeInstanceOf(NotFoundException);
      const outside = svc.proofAccess(stored, '../../etc/passwd');
      await expect(read(svc, new URL(outside.url).searchParams)).rejects.toThrow('fuera de la carpeta de subidas');
    });

    it('fuera del modo local el enlace no existe (404), también en producción sin Cloudinary', async () => {
      const { query } = parts(build({}));
      for (const svc of [build(cloudinaryEnv), build({ NODE_ENV: 'production' })]) {
        await expect(read(svc, query)).rejects.toBeInstanceOf(NotFoundException);
      }
      expect(build({ NODE_ENV: 'production' }).proofAccess(stored, PROOF)).toEqual({ url: stored, expiresAt: null });
    });
  });
});

describe('UploadService: borrado y limpieza (upload-asset-cleanup)', () => {
  const ID = 'reto-constancia/11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/activity/foto';
  afterEach(() => jest.restoreAllMocks());

  describe('deleteAsset en Cloudinary', () => {
    function cloud() {
      const svc = new UploadService(config(cloudinaryEnv));
      svc.onModuleInit();
      return svc;
    }
    it('ok es borrado, not found es no existía, otro resultado lanza y los errores de red se propagan', async () => {
      const destroy = jest.spyOn(cloudinary.uploader, 'destroy');
      destroy.mockResolvedValueOnce({ result: 'ok' });
      await expect(cloud().deleteAsset(ID)).resolves.toBe('deleted');
      // Una foto privada se borra al primer intento, como authenticated
      expect(destroy.mock.calls).toEqual([[ID, { resource_type: 'image', type: 'authenticated', invalidate: true }]]);
      destroy.mockResolvedValueOnce({ result: 'not found' }).mockResolvedValueOnce({ result: 'ok' });
      await expect(cloud().deleteAsset(ID)).resolves.toBe('deleted');
      expect(destroy).toHaveBeenLastCalledWith(ID, { resource_type: 'image', type: 'upload', invalidate: true });
      destroy.mockResolvedValueOnce({ result: 'not found' }).mockResolvedValueOnce({ result: 'not found' });
      await expect(cloud().deleteAsset(ID)).resolves.toBe('not_found');
      destroy.mockResolvedValueOnce({ result: 'error' });
      await expect(cloud().deleteAsset(ID)).rejects.toThrow('destroy respondió error');
      destroy.mockRejectedValueOnce(new Error('red caída'));
      await expect(cloud().deleteAsset(ID)).rejects.toThrow('red caída');
    });

    const PROOF = ID.replace('/activity/', '/payment-proof/');
    const asType = (type: string) => ({ resource_type: 'image', type, invalidate: true });

    it('un comprobante se borra como authenticated', async () => {
      const destroy = jest.spyOn(cloudinary.uploader, 'destroy').mockResolvedValue({ result: 'ok' });
      await expect(cloud().deleteAsset(PROOF)).resolves.toBe('deleted');
      expect(destroy.mock.calls).toEqual([[PROOF, asType('authenticated')]]);
    });

    it('un comprobante público anterior se borra al reintentar como upload', async () => {
      const destroy = jest.spyOn(cloudinary.uploader, 'destroy');
      destroy.mockResolvedValueOnce({ result: 'not found' }).mockResolvedValueOnce({ result: 'ok' });
      await expect(cloud().deleteAsset(PROOF)).resolves.toBe('deleted');
      expect(destroy.mock.calls).toEqual([
        [PROOF, asType('authenticated')],
        [PROOF, asType('upload')],
      ]);
    });

    it('un comprobante que no está en ningún tipo no existía, y un error no se reintenta', async () => {
      const destroy = jest.spyOn(cloudinary.uploader, 'destroy');
      destroy.mockResolvedValue({ result: 'not found' });
      await expect(cloud().deleteAsset(PROOF)).resolves.toBe('not_found');
      expect(destroy).toHaveBeenCalledTimes(2);
      destroy.mockReset();
      destroy.mockResolvedValue({ result: 'error' });
      await expect(cloud().deleteAsset(PROOF)).rejects.toThrow('destroy respondió error');
      expect(destroy).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteAsset en modo local', () => {
    function local() {
      const svc = new UploadService(config({}));
      svc.onModuleInit();
      return svc;
    }
    it('busca primero entre los privados y después entre los públicos', async () => {
      const readdir = jest.spyOn(fs, 'readdir');
      readdir.mockResolvedValueOnce([] as never).mockResolvedValueOnce(['foto.jpg'] as never);
      const rm = jest.spyOn(fs, 'rm').mockResolvedValue(undefined);
      await expect(local().deleteAsset(ID)).resolves.toBe('deleted');
      const dirs = readdir.mock.calls.map((c) => String(c[0]).replace(/\\/g, '/'));
      expect(dirs[0]).toContain('/uploads/_private/reto-constancia/');
      expect(dirs[1]).not.toContain('_private');
      expect(String(rm.mock.calls[0][0]).replace(/\\/g, '/')).not.toContain('_private');
    });

    it('borra el archivo del id con su extensión', async () => {
      jest.spyOn(fs, 'readdir').mockResolvedValue(['otra.png', 'foto.jpg'] as never);
      const rm = jest.spyOn(fs, 'rm').mockResolvedValue(undefined);
      await expect(local().deleteAsset(ID)).resolves.toBe('deleted');
      expect(String(rm.mock.calls[0][0]).replace(/\\/g, '/')).toMatch(/activity\/foto\.jpg$/);
    });

    it('sin archivo o sin carpeta responde no existía', async () => {
      jest.spyOn(fs, 'readdir').mockResolvedValue(['otra.png'] as never);
      await expect(local().deleteAsset(ID)).resolves.toBe('not_found');
      jest.spyOn(fs, 'readdir').mockRejectedValue(Object.assign(new Error('no'), { code: 'ENOENT' }));
      await expect(local().deleteAsset(ID)).resolves.toBe('not_found');
    });

    it('nunca sale de la carpeta de subidas', async () => {
      const rm = jest.spyOn(fs, 'rm').mockResolvedValue(undefined);
      await expect(local().deleteAsset('../../etc/passwd')).rejects.toThrow('fuera de la carpeta de subidas');
      expect(rm).not.toHaveBeenCalled();
    });
  });

  describe('deleteAssetsLater', () => {
    function withPrisma(counts: { photos?: number; proofs?: number } = {}) {
      const prisma = {
        activityPhoto: { count: jest.fn().mockResolvedValue(counts.photos ?? 0) },
        challengeParticipant: { count: jest.fn().mockResolvedValue(counts.proofs ?? 0) },
      };
      const svc = new UploadService(config({}), prisma as never);
      svc.onModuleInit();
      const del = jest.spyOn(svc, 'deleteAsset');
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      return { svc, del, warn, prisma };
    }

    it('nunca lanza: un fallo de almacenamiento queda como aviso con el id', async () => {
      const { svc, del, warn } = withPrisma();
      del.mockRejectedValue(new Error('caído'));
      await expect(svc.deleteAssetsLater([ID])).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(ID);
    });

    it('no existía no es un aviso', async () => {
      const { svc, del, warn } = withPrisma();
      del.mockResolvedValue('not_found');
      await svc.deleteAssetsLater([ID]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('conserva un archivo que otra foto o un comprobante siguen usando', async () => {
      for (const counts of [{ photos: 1 }, { proofs: 1 }]) {
        const { svc, del } = withPrisma(counts);
        await svc.deleteAssetsLater([ID]);
        expect(del).not.toHaveBeenCalled();
      }
    });

    it('ignora las fotos importadas y los ids repetidos', async () => {
      const { svc, del, prisma } = withPrisma();
      del.mockResolvedValue('deleted');
      await svc.deleteAssetsLater(['import/u1/2026-05-04', ID, ID]);
      expect(del).toHaveBeenCalledTimes(1);
      expect(del).toHaveBeenCalledWith(ID);
      expect(prisma.activityPhoto.count).toHaveBeenCalledTimes(1);
    });
  });
});

describe('UploadService: enlaces de fotos (private-activity-photos)', () => {
  const ID = 'reto-constancia/11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/activity/foto';
  const CLOUD = 'https://res.cloudinary.com/demo/image';
  const PRIVATE = { url: `${CLOUD}/authenticated/v1/${ID}.jpg`, cloudinaryId: ID };
  const PUBLIC = { url: `${CLOUD}/upload/v1/${ID}.jpg`, cloudinaryId: ID };
  const LOCAL_PRIVATE = { url: `http://localhost:3000/uploads/_private/${ID}.png`, cloudinaryId: ID };
  const LOCAL_PUBLIC = { url: `http://localhost:3000/uploads/${ID}.png`, cloudinaryId: ID };
  const IMPORTED = { url: 'https://example.com/a.png', cloudinaryId: 'import/u1/2026-05-04' };
  const NOW = new Date('2026-12-03T10:02:00Z').getTime();
  const nowSeconds = NOW / 1000;

  function build(env: Record<string, string | undefined> = cloudinaryEnv) {
    const svc = new UploadService(config(env));
    svc.onModuleInit();
    return svc;
  }
  const query = (url: string) => new URL(url).searchParams;
  const read = (svc: UploadService, q: URLSearchParams) =>
    svc.readPrivatePhoto(q.get('id'), q.get('variant'), q.get('exp'), q.get('sig'));

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('una privada recibe una miniatura propia de 10 a 15 minutos, igual dentro del intervalo', () => {
    const svc = build();
    const first = svc.photoLinks(PRIVATE);
    expect(first.isPrivate).toBe(true);
    const url = new URL(first.thumbUrl);
    expect(url.pathname).toBe('/api/upload/photo');
    expect(url.searchParams.get('variant')).toBe('thumb');
    // 10:02 + 10 min, redondeado hacia arriba al siguiente múltiplo de 5 minutos
    expect(Number(url.searchParams.get('exp'))).toBe(Date.parse('2026-12-03T10:15:00Z') / 1000);
    expect(first.thumbUrl).not.toContain('res.cloudinary.com');
    jest.spyOn(Date, 'now').mockReturnValue(NOW + 120_000);
    expect(svc.photoLinks(PRIVATE).thumbUrl).toBe(first.thumbUrl);
  });

  it('una pública en Cloudinary usa su derivada pública; en local y las importadas, la URL guardada', () => {
    const thumb = `${CLOUD}/upload/c_limit,h_480,w_480/q_auto/f_jpg/v1/${ID}`;
    expect(build().photoLinks(PUBLIC)).toEqual({ isPrivate: false, thumbUrl: thumb });
    expect(build({}).photoLinks(LOCAL_PUBLIC)).toEqual({ isPrivate: false, thumbUrl: LOCAL_PUBLIC.url });
    expect(build().photoLinks(IMPORTED)).toEqual({ isPrivate: false, thumbUrl: IMPORTED.url });
    expect(build({}).photoLinks(LOCAL_PRIVATE).isPrivate).toBe(true);
  });

  it('el enlace de vista vence a los 5 minutos si es privada y no vence si no lo es', () => {
    const access = build().photoAccess(PRIVATE);
    expect(query(access.url).get('variant')).toBe('view');
    expect(query(access.url).get('exp')).toBe(String(nowSeconds + 300));
    expect(access.expiresAt).toBe('2026-12-03T10:07:00.000Z');
    expect(build().photoAccess(PUBLIC)).toEqual({
      url: `${CLOUD}/upload/c_limit,h_2000,w_2000/q_auto/f_jpg/v1/${ID}`,
      expiresAt: null,
    });
    expect(build({}).photoAccess(LOCAL_PUBLIC)).toEqual({ url: LOCAL_PUBLIC.url, expiresAt: null });
    expect(build().photoAccess(IMPORTED)).toEqual({ url: IMPORTED.url, expiresAt: null });
  });

  it('un enlace vencido, alterado, de otro arranque o con un id ajeno responde 403', async () => {
    const svc = build();
    const good = query(svc.photoAccess(PRIVATE).url);
    const [id, variant, exp, sig] = ['id', 'variant', 'exp', 'sig'].map((k) => good.get(k)!);
    const flipped = `${sig.startsWith('0') ? '1' : '0'}${sig.slice(1)}`;
    for (const args of [
      [id, variant, exp, flipped],
      [id, 'thumb', exp, sig],
      [id, 'original', exp, sig],
      [id, variant, String(Number(exp) + 60), sig],
      [`${id}2`, variant, exp, sig],
      [id, variant, exp, 'abc'],
      [undefined, undefined, undefined, undefined],
    ]) {
      await expect(svc.readPrivatePhoto(args[0], args[1], args[2], args[3])).rejects.toThrow(
        'Enlace vencido o no válido',
      );
    }
    await expect(read(build(), good)).rejects.toBeInstanceOf(ForbiddenException);
    // Un enlace de comprobante no sirve como enlace de foto
    const proof = query(build({}).proofAccess(LOCAL_PRIVATE.url, ID).url);
    await expect(build({}).readPrivatePhoto(ID, 'view', proof.get('exp'), proof.get('sig'))).rejects.toThrow(
      'Enlace vencido o no válido',
    );
    // Un id fuera de la carpeta de la plataforma, aunque la firma sea propia
    const outside = svc.photoAccess({ ...PRIVATE, cloudinaryId: 'reto-constancia/../otro' });
    expect(outside).toEqual({ url: PRIVATE.url, expiresAt: null });
    jest.spyOn(Date, 'now').mockReturnValue(NOW + 301_000);
    await expect(read(svc, good)).rejects.toThrow('Enlace vencido o no válido');
  });

  it('con Cloudinary pide la derivada con una URL firmada que no sale del servidor', async () => {
    const svc = build();
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response('jpeg', { status: 200, headers: { 'content-type': 'image/jpeg' } }),
    );
    const link = svc.photoLinks(PRIVATE).thumbUrl;
    const file = await read(svc, query(link));
    const upstream = String(fetchMock.mock.calls[0][0]);
    expect(upstream).toMatch(
      new RegExp(`^${CLOUD}/authenticated/s--[A-Za-z0-9_-]+--/c_limit,h_480,w_480/q_auto/f_jpg/v1/${ID}$`),
    );
    expect(link).not.toContain('s--');
    expect(file.contentType).toBe('image/jpeg');
    // 10:02 → vence 10:15
    expect(file.maxAge).toBe(13 * 60);
    const chunks: Buffer[] = [];
    for await (const chunk of file.content as Readable) chunks.push(Buffer.from(chunk as Uint8Array));
    expect(Buffer.concat(chunks).toString()).toBe('jpeg');
  });

  it('sin derivada responde 404 y cualquier otro fallo 502', async () => {
    const svc = build();
    const q = query(svc.photoAccess(PRIVATE).url);
    const fetchMock = jest.spyOn(global, 'fetch');
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 404 }));
    await expect(read(svc, q)).rejects.toThrow('Foto no encontrada');
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 401 }));
    await expect(read(svc, q)).rejects.toBeInstanceOf(BadGatewayException);
    fetchMock.mockRejectedValueOnce(new Error('red caída'));
    await expect(read(svc, q)).rejects.toThrow('No se pudo cargar la foto');
  });

  it('en local sirve solo el archivo privado, para las dos variantes, sin salir de la carpeta', async () => {
    const svc = build({});
    const readdir = jest.spyOn(fs, 'readdir').mockResolvedValue(['foto.png'] as never);
    jest.spyOn(fs, 'readFile').mockResolvedValue(Buffer.from('png') as never);
    for (const link of [svc.photoLinks(LOCAL_PRIVATE).thumbUrl, svc.photoAccess(LOCAL_PRIVATE).url]) {
      await expect(read(svc, query(link))).resolves.toMatchObject({
        content: Buffer.from('png'),
        contentType: 'image/png',
      });
    }
    for (const call of readdir.mock.calls) {
      expect(String(call[0]).replace(/\\/g, '/')).toContain('/uploads/_private/');
    }
    readdir.mockResolvedValueOnce([] as never);
    await expect(read(svc, query(svc.photoAccess(LOCAL_PRIVATE).url))).rejects.toBeInstanceOf(NotFoundException);
  });
});
