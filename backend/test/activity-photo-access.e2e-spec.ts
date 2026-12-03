import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { applyLocalUploads } from '../src/upload/local-static';

/**
 * Fotos privadas de actividad (cambio private-activity-photos), en modo local. Datos propios en el
 * año 2085 y usuarios `e2e-photo-*`. Un login por usuario (el límite es de 5 por minuto): admin,
 * Ana (con fotos) y Bruno (inscrito, ajeno a las fotos).
 */
describe('Fotos privadas de actividad (e2e, modo local)', () => {
  let app: INestApplication;
  let http: import('http').Server;
  let prisma: PrismaService;
  const token: Record<string, string> = {};
  const id: Record<string, string> = {};
  let challengeId = '';
  let activityId = '';
  let created: Activity;

  const YEAR = 2085;
  const PRIVATE_BYTES = 'foto privada de Ana';
  const PUBLIC_BYTES = 'captura no privada de Ana';
  const auth = (who: string) => ({ Authorization: `Bearer ${token[who]}` });

  interface Photo {
    id: string;
    url: string;
    cloudinaryId: string;
    type: string;
    isPrivate: boolean;
    thumbUrl: string;
  }
  interface Activity {
    id: string;
    photos: Photo[];
  }

  const byType = (activity: Activity, type: string) => activity.photos.find((p) => p.type === type) as Photo;

  const pathOf = (url: string) => {
    const { pathname, search } = new URL(url);
    return `${pathname}${search}`;
  };

  /** Abre un enlace sin sesión, como un `<img>` o una pestaña nueva. */
  const open = (url: string) =>
    request(http)
      .get(pathOf(url))
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks).toString('utf8')));
      });

  const link = (who: string, photoId: string, activity = activityId) =>
    request(http).get(`/api/activities/${activity}/photos/${photoId}/link`).set(auth(who));

  const sign = (body: Record<string, unknown>) =>
    request(http)
      .post('/api/upload/sign')
      .set(auth('ana'))
      .send({ challengeId, purpose: 'activity', ...body });

  /** Sube como la web: firma y reenvía `type` solo cuando la firma lo trae. */
  async function upload(visibility: 'private' | 'public', name: string, content: string) {
    const signed = await sign({ visibility });
    expect(signed.status).toBe(201);
    const req = request(http).post('/api/upload/local').set(auth('ana')).field('folder', signed.body.folder);
    if (signed.body.type) req.field('type', signed.body.type);
    const res = await req.attach('file', Buffer.from(content), name);
    expect(res.status).toBe(201);
    return { url: res.body.secure_url as string, cloudinaryId: res.body.public_id as string };
  }

  async function cleanup() {
    await prisma.challenge.deleteMany({ where: { year: YEAR } });
    await prisma.user.deleteMany({ where: { email: { startsWith: 'e2e-photo-' } } });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>();
    applyLocalUploads(nest);
    nest.setGlobalPrefix('api');
    nest.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await nest.init();
    app = nest;
    http = app.getHttpServer();
    prisma = app.get(PrismaService);
    await cleanup();

    const passwordHash = await argon2.hash('Secret123');
    for (const who of ['admin', 'ana', 'bruno']) {
      const email = `e2e-photo-${who}@reto.local`;
      const role = who === 'admin' ? UserRole.ADMIN : UserRole.PARTICIPANT;
      id[who] = (await prisma.user.create({ data: { email, name: who, passwordHash, role } })).id;
      token[who] = (
        await request(http).post('/api/auth/login').send({ email, password: 'Secret123' })
      ).body.tokens.accessToken;
    }

    const challenge = await request(http)
      .post('/api/challenges')
      .set(auth('admin'))
      .send({
        name: 'E2E Fotos privadas',
        month: 1,
        year: YEAR,
        startDate: `${YEAR}-01-01T00:00:00.000Z`,
        endDate: `${YEAR}-01-28T23:59:59.000Z`,
        validDays: [0, 1, 2, 3, 4, 5, 6],
        minHeartRateMinutes: 0,
      });
    challengeId = challenge.body.id;
    await request(http).post(`/api/challenges/${challengeId}/activate`).set(auth('admin'));
    await prisma.challengeParticipant.createMany({
      data: [id.ana, id.bruno].map((userId) => ({ challengeId, userId })),
    });

    const main = await upload('private', 'entreno.png', PRIVATE_BYTES);
    const capture = await upload('public', 'captura.png', PUBLIC_BYTES);
    const res = await request(http)
      .post('/api/activities')
      .set(auth('ana'))
      .send({
        challengeId,
        date: `${YEAR}-01-05`,
        exerciseType: 'RUNNING',
        durationMinutes: 30,
        photos: [
          { ...main, type: 'ACTIVITY' },
          { ...capture, type: 'HEART_RATE' },
        ],
      });
    expect(res.status).toBe(201);
    created = res.body;
    activityId = created.id;
  });

  afterAll(async () => {
    await cleanup();
    await app?.close();
  });

  afterEach(() => jest.restoreAllMocks());

  it('PHOTO: la firma sigue la privacidad elegida y un comprobante público responde 400', async () => {
    for (const body of [{}, { visibility: 'private' }]) {
      const res = await sign(body);
      expect(res.body.type).toBe('authenticated');
      expect(res.body.eager).toContain('c_limit,h_480,w_480');
    }
    const plain = await sign({ visibility: 'public' });
    expect(plain.body).not.toHaveProperty('type');
    expect(plain.body).not.toHaveProperty('eager');

    const proof = await sign({ purpose: 'payment-proof', visibility: 'public' });
    expect(proof.status).toBe(400);
    expect(proof.body.message).toBe('Los comprobantes siempre son privados');
    for (const body of [{ visibility: 'secreta' }, { visibility: null }, { type: 'authenticated' }, { eager: 'w_1' }]) {
      expect((await sign(body)).status).toBe(400);
    }
  });

  it('PHOTO: lo privado no se sirve de forma estática y lo no privado sí', async () => {
    const main = byType(created, 'ACTIVITY');
    const capture = byType(created, 'HEART_RATE');
    expect(main.isPrivate).toBe(true);
    expect(capture.isPrivate).toBe(false);
    expect(capture.thumbUrl).toBe(capture.url);

    const hidden = new URL(main.url).pathname;
    expect(hidden.startsWith('/uploads/_private/')).toBe(true);
    for (const path of [
      hidden,
      hidden.replace('/_private/', '/'),
      hidden.replace('/_private/', '//_private/'),
      hidden.replace('/_private/', '/%5Fprivate/'),
    ]) {
      expect((await request(http).get(path)).status).toBe(404);
    }
    const visible = await open(capture.url);
    expect(visible.status).toBe(200);
  });

  it('PHOTO: la miniatura privada sirve el archivo sin sesión y con cabeceras privadas', async () => {
    const main = byType(created, 'ACTIVITY');
    const url = new URL(main.thumbUrl);
    expect(url.pathname).toBe('/api/upload/photo');
    const ttl = Number(url.searchParams.get('exp')) - Math.floor(Date.now() / 1000);
    expect(ttl).toBeGreaterThan(590);
    expect(ttl).toBeLessThanOrEqual(900);

    const file = await open(main.thumbUrl);
    expect(file.status).toBe(200);
    expect(file.body).toBe(PRIVATE_BYTES);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['content-disposition']).toBe('inline');
    expect(file.headers['cache-control']).toMatch(/^private, max-age=\d+$/);
    expect(Number(file.headers['cache-control'].split('=')[1])).toBeLessThanOrEqual(ttl);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['content-security-policy']).toBe('sandbox');
  });

  it('PHOTO: dueño y admin reciben el enlace de vista; la no privada, su URL sin vencimiento', async () => {
    const main = byType(created, 'ACTIVITY');
    const capture = byType(created, 'HEART_RATE');
    for (const who of ['ana', 'admin']) {
      const res = await link(who, main.id);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'url']);
      const ttl = new Date(res.body.expiresAt).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(290_000);
      expect(ttl).toBeLessThanOrEqual(300_000);
      expect((await open(res.body.url)).body).toBe(PRIVATE_BYTES);

      const plain = await link(who, capture.id);
      expect(plain.body).toEqual({ url: capture.url, expiresAt: null });
    }
  });

  it('PHOTO: otro participante recibe 403 y una foto o actividad que no está, 404', async () => {
    const main = byType(created, 'ACTIVITY');
    for (const photo of created.photos) {
      const res = await link('bruno', photo.id);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('No puedes ver esta actividad');
      expect(res.body).not.toHaveProperty('url');
    }
    const missing = '00000000-0000-4000-8000-000000000000';
    const noPhoto = await link('ana', missing);
    expect(noPhoto.status).toBe(404);
    expect(noPhoto.body.message).toBe('Foto no encontrada');
    const noActivity = await link('admin', main.id, missing);
    expect(noActivity.status).toBe(404);
    expect(noActivity.body.message).toBe('Actividad no encontrada');
    expect((await request(http).get(`/api/activities/${activityId}/photos/${main.id}/link`)).status).toBe(401);
  });

  it('PHOTO: un enlace vencido o alterado responde 403 Enlace vencido o no válido', async () => {
    const url = new URL(byType(created, 'ACTIVITY').thumbUrl);
    const sig = url.searchParams.get('sig') as string;
    const change = (name: string, value: string) => {
      const next = new URL(url);
      next.searchParams.set(name, value);
      return next;
    };
    const bare = new URL(url);
    bare.search = '';
    for (const bad of [
      change('sig', `${sig.startsWith('0') ? '1' : '0'}${sig.slice(1)}`),
      change('exp', String(Number(url.searchParams.get('exp')) + 3600)),
      change('variant', 'view'),
      change('id', `${url.searchParams.get('id')}x`),
      bare,
    ]) {
      const res = await request(http).get(pathOf(bad.toString()));
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('Enlace vencido o no válido');
    }
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 901_000);
    const expired = await request(http).get(pathOf(url.toString()));
    expect(expired.status).toBe(403);
    expect(expired.body.message).toBe('Enlace vencido o no válido');
  });

  it('PHOTO: ninguna respuesta trae un enlace permanente a una privada ni fotos de otro', async () => {
    const mine = await request(http).get('/api/activities/me').set(auth('ana'));
    const queue = await request(http).get(`/api/activities/pending?challengeId=${challengeId}`).set(auth('admin'));
    const all = await request(http).get(`/api/activities?challengeId=${challengeId}`).set(auth('admin'));
    const one = await request(http).get(`/api/activities/${activityId}`).set(auth('ana'));
    for (const activity of [mine.body[0], queue.body[0], all.body[0], one.body] as Activity[]) {
      const main = byType(activity, 'ACTIVITY');
      expect(main).toMatchObject({ isPrivate: true, url: byType(created, 'ACTIVITY').url });
      expect(main.thumbUrl).toContain('/api/upload/photo?');
      expect(JSON.stringify(activity)).not.toContain('s--');
    }
    // La miniatura es la misma dentro del intervalo de 5 minutos
    const again = await request(http).get(`/api/activities/pending?challengeId=${challengeId}`).set(auth('admin'));
    const thumb = (res: { body: Activity[] }) => byType(res.body[0], 'ACTIVITY').thumbUrl;
    const boundary = (url: string) => Number(new URL(url).searchParams.get('exp'));
    if (boundary(thumb(again)) === boundary(thumb(queue))) expect(thumb(again)).toBe(thumb(queue));
    expect(boundary(thumb(queue)) % 300).toBe(0);

    expect((await request(http).get('/api/activities/me').set(auth('bruno'))).body).toEqual([]);
    const foreign = await request(http).get(`/api/activities/${activityId}`).set(auth('bruno'));
    expect(foreign.status).toBe(403);
  });

  it('PHOTO: muchas miniaturas seguidas no reciben 429', async () => {
    const { thumbUrl } = byType(created, 'ACTIVITY');
    // Más que las 60 de una cola completa y que el límite global de 100 por minuto
    for (let i = 0; i < 120; i++) {
      expect((await request(http).get(pathOf(thumbUrl))).status).toBe(200);
    }
  });

  it('PHOTO: al reenviar, la privada conservada y reetiquetada sigue privada', async () => {
    const main = byType(created, 'ACTIVITY');
    const capture = byType(created, 'HEART_RATE');
    const rejected = await request(http)
      .post(`/api/activities/${activityId}/reject`)
      .set(auth('admin'))
      .send({ reason: 'Etiquetas al revés' });
    expect([200, 201]).toContain(rejected.status);
    expect(byType(rejected.body, 'ACTIVITY').isPrivate).toBe(true);

    const res = await request(http)
      .put(`/api/activities/${activityId}/resubmission`)
      .set(auth('ana'))
      .send({
        exerciseType: 'RUNNING',
        durationMinutes: 30,
        photos: [
          { url: capture.url, cloudinaryId: capture.cloudinaryId, type: 'ACTIVITY' },
          { url: main.url, cloudinaryId: main.cloudinaryId, type: 'HEART_RATE' },
        ],
      });
    expect(res.status).toBe(200);
    expect(byType(res.body, 'HEART_RATE')).toMatchObject({
      id: main.id,
      url: main.url,
      isPrivate: true,
    });
    expect(byType(res.body, 'ACTIVITY')).toMatchObject({ id: capture.id, isPrivate: false });
    expect((await open(byType(res.body, 'HEART_RATE').thumbUrl)).body).toBe(PRIVATE_BYTES);

    const validated = await request(http).post(`/api/activities/${activityId}/validate`).set(auth('admin')).send({});
    expect(byType(validated.body, 'HEART_RATE').isPrivate).toBe(true);
  });
});
