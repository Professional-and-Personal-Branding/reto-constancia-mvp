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
 * Comprobantes privados (cambio private-payment-proofs), en modo local. Datos propios en el año
 * 2086 y usuarios `e2e-proof-*`. Un login por usuario (el límite es de 5 por minuto): admin, Ana
 * (con comprobante), Bruno (inscrito sin comprobante) y Caro (no inscrita).
 */
describe('Acceso a comprobantes de pago (e2e, modo local)', () => {
  let app: INestApplication;
  let http: import('http').Server;
  let prisma: PrismaService;
  const token: Record<string, string> = {};
  const id: Record<string, string> = {};
  let challengeId = '';
  let proofPath = '';
  let activityPath = '';

  const YEAR = 2086;
  const BYTES = 'comprobante de Ana';
  const auth = (who: string) => ({ Authorization: `Bearer ${token[who]}` });

  const ownLink = (who: string, challenge = challengeId) =>
    request(http).get(`/api/challenges/${challenge}/participants/me/payment-proof`).set(auth(who));
  const userLink = (who: string, user: string, challenge = challengeId) =>
    request(http).get(`/api/challenges/${challenge}/participants/${id[user]}/payment-proof`).set(auth(who));

  /** Abre un enlace sin sesión, como una pestaña nueva. */
  const open = (url: string) => {
    const { pathname, search } = new URL(url);
    return request(http)
      .get(`${pathname}${search}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks).toString('utf8')));
      });
  };

  async function upload(purpose: 'activity' | 'payment-proof', name: string, content: string) {
    const folder = `reto-constancia/${challengeId}/${id.ana}/${purpose}`;
    const res = await request(http)
      .post('/api/upload/local')
      .set(auth('ana'))
      .field('folder', folder)
      .attach('file', Buffer.from(content), name);
    expect(res.status).toBe(201);
    return { url: res.body.secure_url as string, cloudinaryId: res.body.public_id as string };
  }

  async function cleanup() {
    await prisma.challenge.deleteMany({ where: { year: YEAR } });
    await prisma.user.deleteMany({ where: { email: { startsWith: 'e2e-proof-' } } });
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
    for (const who of ['admin', 'ana', 'bruno', 'caro']) {
      const email = `e2e-proof-${who}@reto.local`;
      const role = who === 'admin' ? UserRole.ADMIN : UserRole.PARTICIPANT;
      id[who] = (await prisma.user.create({ data: { email, name: who, passwordHash, role } })).id;
      token[who] = (
        await request(http).post('/api/auth/login').send({ email, password: 'Secret123' })
      ).body.tokens.accessToken;
    }

    const created = await request(http)
      .post('/api/challenges')
      .set(auth('admin'))
      .send({
        name: 'E2E Comprobantes',
        month: 1,
        year: YEAR,
        startDate: `${YEAR}-01-01T00:00:00.000Z`,
        endDate: `${YEAR}-01-28T23:59:59.000Z`,
        validDays: [0, 1, 2, 3, 4, 5, 6],
        minHeartRateMinutes: 0,
        feePerParticipant: 100,
      });
    challengeId = created.body.id;
    await request(http).post(`/api/challenges/${challengeId}/activate`).set(auth('admin'));
    await prisma.challengeParticipant.createMany({
      data: [id.ana, id.bruno].map((userId) => ({ challengeId, userId })),
    });

    const proof = await upload('payment-proof', 'recibo.pdf', BYTES);
    const photo = await upload('activity', 'entreno.png', 'foto');
    proofPath = new URL(proof.url).pathname;
    activityPath = new URL(photo.url).pathname;
    const saved = await request(http)
      .patch(`/api/challenges/${challengeId}/participants/me/payment-proof`)
      .set(auth('ana'))
      .send({ paymentProofUrl: proof.url, paymentProofCloudinaryId: proof.cloudinaryId });
    expect(saved.status).toBe(200);
    expect(saved.body.hasPaymentProof).toBe(true);
    expect(saved.body).not.toHaveProperty('paymentProofUrl');
    expect(saved.body).not.toHaveProperty('paymentProofCloudinaryId');
  });

  afterAll(async () => {
    await cleanup();
    await app?.close();
  });

  afterEach(() => jest.restoreAllMocks());

  it('PROOF: el comprobante no se sirve de forma estática y la foto de actividad sí', async () => {
    expect((await request(http).get(proofPath)).status).toBe(404);
    expect((await request(http).get(proofPath.replace('payment-proof', 'PAYMENT%2DPROOF'))).status).toBe(404);
    expect((await request(http).get(activityPath)).status).toBe(200);
  });

  it('PROOF: el dueño y el admin reciben un enlace de 5 minutos que entrega el archivo', async () => {
    for (const res of [await ownLink('ana'), await userLink('admin', 'ana')]) {
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'url']);
      const ttl = new Date(res.body.expiresAt).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(290_000);
      expect(ttl).toBeLessThanOrEqual(300_000);
      expect(new URL(res.body.url).pathname).toBe('/api/upload/local/file');

      const file = await open(res.body.url);
      expect(file.status).toBe(200);
      expect(file.body).toBe(BYTES);
      expect(file.headers['content-type']).toBe('application/pdf');
      expect(file.headers['content-disposition']).toBe('inline');
      expect(file.headers['cache-control']).toBe('no-store');
      expect(file.headers['x-content-type-options']).toBe('nosniff');
      expect(file.headers['content-security-policy']).toBe('sandbox');
    }
  });

  it('PROOF: otro participante recibe 403 en las dos rutas y no se entera de nada', async () => {
    const own = await ownLink('caro');
    expect(own.status).toBe(403);
    expect(own.body.message).toBe('No participas en este reto');
    for (const who of ['caro', 'bruno']) {
      for (const target of ['ana', 'bruno']) {
        const res = await userLink(who, target);
        expect(res.status).toBe(403);
        expect(res.body).not.toHaveProperty('url');
      }
    }
    expect((await request(http).get(`/api/challenges/${challengeId}/participants/me/payment-proof`)).status).toBe(401);
  });

  it('PROOF: sin comprobante o sin reto responde 404', async () => {
    for (const res of [await ownLink('bruno'), await userLink('admin', 'bruno'), await userLink('admin', 'caro')]) {
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('No hay comprobante cargado');
    }
    const missing = '00000000-0000-4000-8000-000000000000';
    for (const res of [await ownLink('ana', missing), await userLink('admin', 'ana', missing)]) {
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Reto no encontrado');
    }
  });

  it('PROOF: un enlace vencido o alterado responde 403 Enlace vencido o no válido', async () => {
    const url = new URL((await ownLink('ana')).body.url);
    const sig = url.searchParams.get('sig')!;
    const altered = new URL(url);
    altered.searchParams.set('sig', `${sig.startsWith('0') ? '1' : '0'}${sig.slice(1)}`);
    const extended = new URL(url);
    extended.searchParams.set('exp', String(Number(url.searchParams.get('exp')) + 3600));
    const bare = new URL(url);
    bare.search = '';

    for (const bad of [altered, extended, bare]) {
      const res = await request(http).get(`${bad.pathname}${bad.search}`);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('Enlace vencido o no válido');
    }

    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 301_000);
    const expired = await request(http).get(`${url.pathname}${url.search}`);
    expect(expired.status).toBe(403);
    expect(expired.body.message).toBe('Enlace vencido o no válido');
  });

  it('PROOF: me y las filas del admin dicen si hay comprobante, sin URL ni id', async () => {
    const mine = await request(http).get(`/api/challenges/${challengeId}`).set(auth('ana'));
    expect(mine.body.me.hasPaymentProof).toBe(true);
    const detail = await request(http).get(`/api/challenges/${challengeId}`).set(auth('admin'));
    const list = await request(http).get(`/api/challenges/${challengeId}/participants`).set(auth('admin'));
    for (const rows of [detail.body.participants, list.body]) {
      const proof = Object.fromEntries(
        rows.map((r: { userId: string; hasPaymentProof: boolean }) => [r.userId, r.hasPaymentProof]),
      );
      expect(proof).toEqual({ [id.ana]: true, [id.bruno]: false });
    }
    const marked = await request(http)
      .patch(`/api/challenges/${challengeId}/participants/${id.ana}/payment`)
      .set(auth('admin'))
      .send({ paid: false });
    expect(marked.body.hasPaymentProof).toBe(true);
    for (const body of [mine.body, detail.body, list.body, marked.body]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain('paymentProofUrl');
      expect(text).not.toContain('paymentProofCloudinaryId');
      expect(text).not.toContain('/payment-proof/');
    }
  });

  it('PROOF: un comprobante externo se devuelve tal cual y con expiresAt null', async () => {
    const external = 'https://placehold.co/600x400.png';
    await prisma.challengeParticipant.update({
      where: { challengeId_userId: { challengeId, userId: id.bruno } },
      data: { paymentProofUrl: external, paymentProofCloudinaryId: 'seed/bruno' },
    });
    for (const res of [await ownLink('bruno'), await userLink('admin', 'bruno')]) {
      expect(res.body).toEqual({ url: external, expiresAt: null });
    }
  });

  it('PROOF: con el reto cerrado el comprobante se sigue abriendo', async () => {
    const closed = await request(http).post(`/api/challenges/${challengeId}/close`).set(auth('admin'));
    expect([200, 201]).toContain(closed.status);
    // Repetir el cierre por PATCH no cambia nada y tampoco devuelve las inscripciones
    const again = await request(http)
      .patch(`/api/challenges/${challengeId}`)
      .set(auth('admin'))
      .send({ status: 'COMPLETED' });
    expect(again.status).toBe(200);
    expect(again.body).not.toHaveProperty('participants');
    for (const res of [await ownLink('ana'), await userLink('admin', 'ana')]) {
      expect(res.status).toBe(200);
      expect((await open(res.body.url)).body).toBe(BYTES);
    }
  });
});
