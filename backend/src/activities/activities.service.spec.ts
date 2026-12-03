import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ActivityStatus, ChallengeStatus, ExerciseType, PhotoType, UserRole } from '@prisma/client';

import { ActivitiesService } from './activities.service';
import { assessHeartRate } from './heart-rate-rule';
import { ChallengesService } from '../challenges/challenges.service';
import { ResultsService } from '../challenges/results.service';
import { PrismaService } from '../prisma/prisma.service';
import { UploadService } from '../upload/upload.service';
import { CreateActivityDto } from './dto/create-activity.dto';
import { localUploads, ownedAsset } from '../../test/helpers/assets';
import { withLocks } from '../../test/helpers/prisma-lock';

const challenge = {
  id: 'c1',
  status: ChallengeStatus.ACTIVE,
  startDate: new Date('2026-05-01T00:00:00Z'),
  endDate: new Date('2026-05-31T23:59:59Z'),
  validDays: [0, 1, 2, 3, 4, 5, 6],
  minHeartRateMinutes: 20,
};

// Evidencia propia de u1 en el reto c1 (spec upload-guardrails)
const activityPhoto = { ...ownedAsset({ challengeId: 'c1', userId: 'u1', name: 'a' }), type: PhotoType.ACTIVITY };
const hrPhoto = { ...ownedAsset({ challengeId: 'c1', userId: 'u1', name: 'hr' }), type: PhotoType.HEART_RATE };

function baseDto(over: Partial<CreateActivityDto> = {}): CreateActivityDto {
  return {
    challengeId: 'c1',
    date: '2026-05-06',
    exerciseType: ExerciseType.RUNNING,
    durationMinutes: 30,
    photos: [activityPhoto, hrPhoto],
    ...over,
  } as CreateActivityDto;
}

function buildPrisma(opts: { challenge?: unknown; activity?: unknown; many?: unknown[] } = {}) {
  const create = jest.fn(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: 'act1', ...data, photos: [] }),
  );
  const update = jest.fn(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: 'act1', ...(opts.activity as object), ...data }),
  );
  const prisma = withLocks({
    challenge: { findUnique: jest.fn().mockResolvedValue(opts.challenge ?? challenge) },
    challengeParticipant: { findUnique: jest.fn().mockResolvedValue({ id: 'p1' }) },
    dailyActivity: {
      create,
      update,
      findUnique: jest.fn().mockResolvedValue(opts.activity ?? null),
      findMany: jest.fn().mockResolvedValue(opts.many ?? []),
    },
  } as unknown as PrismaService);
  return { prisma, create, update };
}

function service(prisma: PrismaService) {
  const uploads = localUploads();
  return new ActivitiesService(prisma, new ChallengesService(prisma, uploads, new ResultsService(prisma)), uploads);
}

describe('privacidad de las fotos (private-activity-photos)', () => {
  const CLOUD = 'https://res.cloudinary.com/demo/image';
  const photoId = (name: string) => ownedAsset({ challengeId: 'c1', userId: 'u1', name }).cloudinaryId;
  const open = { ...activityPhoto, id: 'ph1' };
  const hidden = {
    id: 'ph2',
    url: activityPhoto.url.replace('/uploads/', '/uploads/_private/').replace('/a.png', '/hr.png'),
    cloudinaryId: photoId('hr'),
    type: PhotoType.HEART_RATE,
  };
  const imported = { id: 'ph3', url: 'https://example.com/i.png', cloudinaryId: 'import/u1/x', type: PhotoType.METRICS };
  const stored = { id: 'act1', userId: 'u1', challengeId: 'c1', challenge, photos: [open, hidden, imported] };

  it('guarda una foto autenticada sin su firma de entrega', async () => {
    const { prisma, create } = buildPrisma();
    const env: Record<string, string> = {
      CLOUDINARY_CLOUD_NAME: 'demo',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: 'secret',
    };
    const uploads = new UploadService({ get: (k: string, f?: unknown) => env[k] ?? f } as unknown as ConfigService);
    uploads.onModuleInit();
    const svc = new ActivitiesService(prisma, new ChallengesService(prisma, uploads, new ResultsService(prisma)), uploads);
    const main = photoId('a');
    const hr = photoId('hr');
    await svc.create(
      'u1',
      baseDto({
        heartRateMinutes: 25,
        photos: [
          { url: `${CLOUD}/upload/v1/${main}.jpg`, cloudinaryId: main, type: PhotoType.ACTIVITY },
          { url: `${CLOUD}/authenticated/s--AbC_1--/v1/${hr}.jpg`, cloudinaryId: hr, type: PhotoType.HEART_RATE },
        ],
      }),
    );
    const data = create.mock.calls[0][0].data as { photos: { create: { url: string }[] } };
    expect(data.photos.create.map((p) => p.url)).toEqual([
      `${CLOUD}/upload/v1/${main}.jpg`,
      `${CLOUD}/authenticated/v1/${hr}.jpg`,
    ]);
  });

  it('cada foto sale con isPrivate y thumbUrl, y conserva sus campos', async () => {
    const { prisma } = buildPrisma({ activity: stored, many: [stored] });
    for (const activity of [await service(prisma).findOne('act1'), (await service(prisma).findMine('u1'))[0]]) {
      const [a, b, c] = (activity as unknown as { photos: Record<string, unknown>[] }).photos;
      expect(a).toEqual({ ...open, isPrivate: false, thumbUrl: open.url });
      expect(b).toMatchObject({ ...hidden, isPrivate: true });
      expect(String(b.thumbUrl)).toContain('/api/upload/photo?');
      expect(c).toEqual({ ...imported, isPrivate: false, thumbUrl: imported.url });
    }
  });

  it('el enlace de vista lo reciben el dueño y el admin; la privada vence y las demás no', async () => {
    const svc = service(buildPrisma({ activity: stored }).prisma);
    for (const [user, role] of [
      ['u1', UserRole.PARTICIPANT],
      ['admin', UserRole.ADMIN],
    ] as const) {
      const link = await svc.photoLink('act1', 'ph2', user, role);
      expect(link.url).toContain('variant=view');
      expect(link.expiresAt).not.toBeNull();
    }
    await expect(svc.photoLink('act1', 'ph1', 'u1', UserRole.PARTICIPANT)).resolves.toEqual({
      url: open.url,
      expiresAt: null,
    });
    await expect(svc.photoLink('act1', 'ph3', 'u1', UserRole.PARTICIPANT)).resolves.toEqual({
      url: imported.url,
      expiresAt: null,
    });
  });

  it('el enlace de vista responde 403 a otro participante y 404 a una foto o actividad que no está', async () => {
    const svc = service(buildPrisma({ activity: stored }).prisma);
    await expect(svc.photoLink('act1', 'ph2', 'u2', UserRole.PARTICIPANT)).rejects.toThrow(
      'No puedes ver esta actividad',
    );
    await expect(svc.photoLink('act1', 'otra', 'u1', UserRole.PARTICIPANT)).rejects.toThrow('Foto no encontrada');
    await expect(
      service(buildPrisma().prisma).photoLink('nada', 'ph1', 'u1', UserRole.ADMIN),
    ).rejects.toThrow('Actividad no encontrada');
  });
});

describe('assessHeartRate (regla pura)', () => {
  const rule = { minHeartRateMinutes: 20 };

  it('cumple con minutos >= mínimo y captura', () => {
    expect(assessHeartRate(rule, { heartRateMinutes: 25, hasHeartRateProof: true })).toEqual({
      compliant: true,
      reasons: [],
    });
  });

  it('no cumple si los minutos están por debajo del mínimo (menciona el mínimo)', () => {
    const r = assessHeartRate(rule, { heartRateMinutes: 15, hasHeartRateProof: true });
    expect(r.compliant).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/20/);
  });

  it('no cumple si faltan los minutos', () => {
    const r = assessHeartRate(rule, { heartRateMinutes: null, hasHeartRateProof: true });
    expect(r.compliant).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/minutos/i);
  });

  it('no cumple sin captura de FC', () => {
    const r = assessHeartRate(rule, { heartRateMinutes: 40, hasHeartRateProof: false });
    expect(r.compliant).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/captura/i);
  });

  it('un reto con mínimo 0 no aplica la regla', () => {
    expect(
      assessHeartRate({ minHeartRateMinutes: 0 }, { heartRateMinutes: null, hasHeartRateProof: false })
        .compliant,
    ).toBe(true);
  });
});

describe('ActivitiesService.create (regla de FC)', () => {
  it('rechaza minutos con FC mayores a la duración', async () => {
    const { prisma, create } = buildPrisma();
    await expect(
      service(prisma).create('u1', baseDto({ durationMinutes: 30, heartRateMinutes: 45 })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza una actividad por debajo del mínimo mencionando el mínimo', async () => {
    const { prisma, create } = buildPrisma();
    await expect(
      service(prisma).create('u1', baseDto({ heartRateMinutes: 15 })),
    ).rejects.toThrow(/20/);
    expect(create).not.toHaveBeenCalled();
  });

  it('deriva hasHeartRateProof de las fotos: sin foto HEART_RATE se rechaza aunque el flag venga true', async () => {
    const { prisma, create } = buildPrisma();
    await expect(
      service(prisma).create(
        'u1',
        baseDto({ heartRateMinutes: 25, hasHeartRateProof: true, photos: [activityPhoto] }),
      ),
    ).rejects.toThrow(/captura/i);
    expect(create).not.toHaveBeenCalled();
  });

  it('crea una actividad conforme con heartRateCompliant=true y el flag derivado', async () => {
    const { prisma, create } = buildPrisma();
    const result = await service(prisma).create('u1', baseDto({ heartRateMinutes: 25 }));
    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.heartRateMinutes).toBe(25);
    expect(data.hasHeartRateProof).toBe(true);
    expect(result.heartRateCompliant).toBe(true);
  });

  it('con mínimo 0 acepta actividades sin minutos ni captura', async () => {
    const { prisma, create } = buildPrisma({ challenge: { ...challenge, minHeartRateMinutes: 0 } });
    const result = await service(prisma).create('u1', baseDto({ photos: [activityPhoto] }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(result.heartRateCompliant).toBe(true);
  });
});

describe('ActivitiesService.create (evidencia propia)', () => {
  it('acepta la foto de actividad y la captura de FC de la propia carpeta', async () => {
    const { prisma, create } = buildPrisma();
    await service(prisma).create('u1', baseDto({ heartRateMinutes: 25 }));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rechaza una foto subida fuera de la plataforma', async () => {
    const { prisma, create } = buildPrisma();
    const external = { url: 'https://example.com/a.jpg', cloudinaryId: 'e2e/a', type: PhotoType.ACTIVITY };
    await expect(service(prisma).create('u1', baseDto({ photos: [external] }))).rejects.toThrow(
      'La foto debe subirse desde la plataforma',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza la foto de otro participante del mismo reto', async () => {
    const { prisma, create } = buildPrisma();
    const foreign = { ...ownedAsset({ challengeId: 'c1', userId: 'u2', name: 'a' }), type: PhotoType.ACTIVITY };
    await expect(service(prisma).create('u1', baseDto({ photos: [foreign, hrPhoto] }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza un comprobante usado como foto de actividad', async () => {
    const { prisma, create } = buildPrisma();
    const proof = { ...ownedAsset({ challengeId: 'c1', userId: 'u1', purpose: 'payment-proof', name: 'p' }), type: PhotoType.ACTIVITY };
    await expect(service(prisma).create('u1', baseDto({ photos: [proof, hrPhoto] }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('rechaza la misma foto adjunta dos veces', async () => {
    const { prisma, create } = buildPrisma();
    await expect(
      service(prisma).create('u1', baseDto({ photos: [activityPhoto, { ...activityPhoto, type: PhotoType.HEART_RATE }] })),
    ).rejects.toThrow('La misma foto no puede adjuntarse dos veces');
    expect(create).not.toHaveBeenCalled();
  });
});

describe('ActivitiesService.validate (override)', () => {
  const pendingNonCompliant = {
    id: 'act1',
    status: ActivityStatus.PENDING,
    heartRateMinutes: 10,
    hasHeartRateProof: true,
    challenge: { minHeartRateMinutes: 20 },
    photos: [],
  };
  const pendingCompliant = { ...pendingNonCompliant, heartRateMinutes: 25 };

  it('rechaza validar una actividad no conforme sin override', async () => {
    const { prisma, update } = buildPrisma({ activity: pendingNonCompliant });
    await expect(service(prisma).validate('act1', 'admin')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('rechaza override sin nota', async () => {
    const { prisma, update } = buildPrisma({ activity: pendingNonCompliant });
    await expect(
      service(prisma).validate('act1', 'admin', { override: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('valida con override y guarda la nota; heartRateCompliant sigue false', async () => {
    const { prisma, update } = buildPrisma({ activity: pendingNonCompliant });
    const result = await service(prisma).validate('act1', 'admin', {
      override: true,
      note: 'Registro histórico verificado en persona',
    });
    expect(update).toHaveBeenCalledTimes(1);
    const data = update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.status).toBe(ActivityStatus.VALIDATED);
    expect(data.validationNote).toBe('Registro histórico verificado en persona');
    expect(result.heartRateCompliant).toBe(false);
  });

  it('valida una actividad conforme sin cuerpo y sin nota', async () => {
    const { prisma, update } = buildPrisma({ activity: pendingCompliant });
    const result = await service(prisma).validate('act1', 'admin');
    const data = update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.validationNote).toBeNull();
    expect(result.heartRateCompliant).toBe(true);
  });
});

describe('ActivitiesService.findPending (heartRateCompliant derivado)', () => {
  it('marca cada actividad según la regla de su reto', async () => {
    const { prisma } = buildPrisma({
      many: [
        { id: 'a', heartRateMinutes: 25, hasHeartRateProof: true, challenge: { minHeartRateMinutes: 20 } },
        { id: 'b', heartRateMinutes: 10, hasHeartRateProof: true, challenge: { minHeartRateMinutes: 20 } },
      ],
    });
    const list = await service(prisma).findPending({ challengeId: 'c1' });
    expect(list.map((a) => a.heartRateCompliant)).toEqual([true, false]);
  });
});

describe('ActivitiesService: cola de validación (validation-queue-filters)', () => {
  const findManyOf = (prisma: PrismaService) =>
    (prisma as unknown as { dailyActivity: { findMany: jest.Mock } }).dailyActivity.findMany;

  it('findPending ordena de la más antigua a la más nueva por defecto y filtra por reto y PENDING', async () => {
    const { prisma } = buildPrisma();
    await service(prisma).findPending({ challengeId: 'c1' });
    const call = findManyOf(prisma).mock.calls[0][0];
    expect(call.where).toEqual({ challengeId: 'c1', status: ActivityStatus.PENDING });
    expect(call.orderBy).toEqual([{ date: 'asc' }, { createdAt: 'asc' }]);
  });

  it('findPending con order=desc invierte el orden y sin reto lista todos', async () => {
    const { prisma } = buildPrisma();
    await service(prisma).findPending({ order: 'desc' });
    const call = findManyOf(prisma).mock.calls[0][0];
    expect(call.where).toEqual({ status: ActivityStatus.PENDING });
    expect(call.orderBy).toEqual([{ date: 'desc' }, { createdAt: 'desc' }]);
  });

  it('findAll sin order conserva el orden descendente y trae nombre y estado del reto', async () => {
    const { prisma } = buildPrisma();
    await service(prisma).findAll({});
    const call = findManyOf(prisma).mock.calls[0][0];
    expect(call.orderBy).toEqual([{ date: 'desc' }, { createdAt: 'desc' }]);
    expect(call.include.challenge.select).toMatchObject({ name: true, status: true });
  });

  it('countPending cuenta las PENDING de retos ACTIVE', async () => {
    const { prisma } = buildPrisma();
    const count = jest.fn().mockResolvedValue(3);
    (prisma as unknown as { dailyActivity: { count: jest.Mock } }).dailyActivity.count = count;
    expect(await service(prisma).countPending()).toEqual({ count: 3 });
    expect(count).toHaveBeenCalledWith({
      where: { status: ActivityStatus.PENDING, challenge: { status: ChallengeStatus.ACTIVE } },
    });
  });
});

describe('ActivitiesService.findOneForViewer (solo el dueño o un admin)', () => {
  const owned = {
    id: 'act1',
    userId: 'ana',
    status: ActivityStatus.PENDING,
    heartRateMinutes: 25,
    hasHeartRateProof: true,
    photos: [],
    challenge,
  };

  it('el dueño recibe su actividad con heartRateCompliant', async () => {
    const { prisma } = buildPrisma({ activity: owned });
    const a = await service(prisma).findOneForViewer('act1', 'ana', UserRole.PARTICIPANT);
    expect(a.id).toBe('act1');
    expect(a.heartRateCompliant).toBe(true);
  });

  it('otro participante recibe 403 con el mensaje exacto', async () => {
    const { prisma } = buildPrisma({ activity: owned });
    await expect(
      service(prisma).findOneForViewer('act1', 'bruno', UserRole.PARTICIPANT),
    ).rejects.toThrow(new ForbiddenException('No puedes ver esta actividad'));
  });

  it('un admin recibe cualquier actividad', async () => {
    const { prisma } = buildPrisma({ activity: owned });
    const a = await service(prisma).findOneForViewer('act1', 'admin', UserRole.ADMIN);
    expect(a.userId).toBe('ana');
  });

  it('una actividad inexistente da 404 a cualquier rol', async () => {
    const { prisma } = buildPrisma();
    await expect(
      service(prisma).findOneForViewer('nope', 'ana', UserRole.PARTICIPANT),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('ActivitiesService: reto cerrado (closed-challenge-freeze)', () => {
  const closed = { ...challenge, status: ChallengeStatus.COMPLETED };
  const pending = {
    id: 'act1',
    challengeId: 'c1',
    userId: 'u1',
    status: ActivityStatus.PENDING,
    heartRateMinutes: 25,
    hasHeartRateProof: true,
    challenge: closed,
    photos: [],
  };
  function build(activity: unknown, ch: unknown = closed) {
    const built = buildPrisma({ activity, challenge: ch });
    const remove = jest.fn().mockResolvedValue(undefined);
    (built.prisma as unknown as { dailyActivity: Record<string, unknown> }).dailyActivity.delete = remove;
    return { ...built, remove };
  }

  it('validar, rechazar o borrar en un reto cerrado responde 400, también al admin', async () => {
    const { prisma, update, remove } = build(pending);
    const svc = service(prisma);
    const msg = 'El reto está cerrado; sus actividades son definitivas';
    await expect(svc.validate('act1', 'admin')).rejects.toThrow(msg);
    await expect(svc.reject('act1', 'admin', 'motivo')).rejects.toThrow(msg);
    await expect(svc.remove('act1', 'admin', UserRole.ADMIN)).rejects.toThrow(msg);
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('el reto cerrado va antes que los chequeos de dueño y de estado', async () => {
    const { prisma, remove } = build({ ...pending, status: ActivityStatus.VALIDATED });
    const svc = service(prisma);
    // Un extraño y el dueño de una validada reciben 400, no 403
    await expect(svc.remove('act1', 'otro', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.remove('act1', 'u1', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(BadRequestException);
    // Validar de nuevo una ya validada deja de ser un no-op
    await expect(svc.validate('act1', 'admin')).rejects.toBeInstanceOf(BadRequestException);
    expect(remove).not.toHaveBeenCalled();
  });

  it('crear una actividad cuando el reto se cerró bajo el lock responde "El reto no está activo"', async () => {
    const { prisma, create } = buildPrisma();
    // El chequeo previo lee ACTIVE; el lock ve el reto ya cerrado
    (prisma as unknown as { $queryRaw: jest.Mock }).$queryRaw.mockResolvedValueOnce([{ id: 'c1', status: ChallengeStatus.COMPLETED }]);
    await expect(service(prisma).create('u1', baseDto({ heartRateMinutes: 25 }))).rejects.toThrow('El reto no está activo');
    expect(create).not.toHaveBeenCalled();
  });

  it('en un reto activo, borrar sigue las reglas de siempre', async () => {
    const { prisma, remove } = build({ ...pending, challenge }, challenge);
    const svc = service(prisma);
    await expect(svc.remove('act1', 'otro', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(ForbiddenException);
    await svc.remove('act1', 'u1', UserRole.PARTICIPANT);
    expect(remove).toHaveBeenCalledWith({ where: { id: 'act1' } });
  });

  it('decide con la actividad releída bajo el lock', async () => {
    const { prisma, update } = build({ ...pending, challenge }, challenge);
    // Fuera del lock se ve PENDING; adentro ya está VALIDATED: no se vuelve a escribir
    (prisma as unknown as { dailyActivity: { findUnique: jest.Mock } }).dailyActivity.findUnique
      .mockResolvedValueOnce({ ...pending, challenge })
      .mockResolvedValueOnce({ ...pending, challenge, status: ActivityStatus.VALIDATED });
    const result = await service(prisma).validate('act1', 'admin');
    expect(result.status).toBe(ActivityStatus.VALIDATED);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('ActivitiesService.remove: libera las fotos (upload-asset-cleanup)', () => {
  function build(ch: unknown) {
    const activity = {
      id: 'act1',
      challengeId: 'c1',
      userId: 'u1',
      status: ActivityStatus.PENDING,
      challenge: ch,
      photos: [{ cloudinaryId: 'reto-constancia/c1/u1/activity/a' }, { cloudinaryId: 'reto-constancia/c1/u1/activity/hr' }],
    };
    const { prisma } = buildPrisma({ activity, challenge: ch });
    const remove = jest.fn().mockResolvedValue(undefined);
    (prisma as unknown as { dailyActivity: Record<string, unknown> }).dailyActivity.delete = remove;
    const uploads = localUploads();
    const later = jest.spyOn(uploads, 'deleteAssetsLater').mockResolvedValue(undefined);
    const svc = new ActivitiesService(prisma, new ChallengesService(prisma, uploads, new ResultsService(prisma)), uploads);
    return { svc, later, remove };
  }

  it('después de borrar pide liberar las fotos de la actividad', async () => {
    const { svc, later, remove } = build(challenge);
    await svc.remove('act1', 'u1', UserRole.PARTICIPANT);
    expect(remove).toHaveBeenCalled();
    expect(later).toHaveBeenCalledWith(['reto-constancia/c1/u1/activity/a', 'reto-constancia/c1/u1/activity/hr']);
  });

  it('si el borrado se rechaza no libera nada', async () => {
    const closed = build({ ...challenge, status: ChallengeStatus.COMPLETED });
    await expect(closed.svc.remove('act1', 'u1', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(BadRequestException);
    expect(closed.later).not.toHaveBeenCalled();
    const stranger = build(challenge);
    await expect(stranger.svc.remove('act1', 'otro', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(ForbiddenException);
    expect(stranger.later).not.toHaveBeenCalled();
  });
});

describe('ActivitiesService.remove: retirar una actividad rechazada (activity-withdrawal)', () => {
  const photoIds = ['reto-constancia/c1/u1/activity/a', 'reto-constancia/c1/u1/activity/hr'];
  function build(status: ActivityStatus, ch: unknown = challenge) {
    const activity = {
      id: 'act1',
      challengeId: 'c1',
      userId: 'u1',
      status,
      challenge: ch,
      photos: photoIds.map((cloudinaryId) => ({ cloudinaryId })),
    };
    const { prisma } = buildPrisma({ activity, challenge: ch });
    const remove = jest.fn().mockResolvedValue(undefined);
    (prisma as unknown as { dailyActivity: Record<string, unknown> }).dailyActivity.delete = remove;
    const uploads = localUploads();
    const later = jest.spyOn(uploads, 'deleteAssetsLater').mockResolvedValue(undefined);
    const svc = new ActivitiesService(prisma, new ChallengesService(prisma, uploads, new ResultsService(prisma)), uploads);
    return { prisma, svc, later, remove };
  }

  it('el dueño retira su actividad rechazada y se liberan sus fotos', async () => {
    const { svc, later, remove } = build(ActivityStatus.REJECTED);
    await svc.remove('act1', 'u1', UserRole.PARTICIPANT);
    expect(remove).toHaveBeenCalledWith({ where: { id: 'act1' } });
    expect(later).toHaveBeenCalledWith(photoIds);
  });

  it('una actividad validada no se retira y no libera nada', async () => {
    const { svc, later, remove } = build(ActivityStatus.VALIDATED);
    await expect(svc.remove('act1', 'u1', UserRole.PARTICIPANT)).rejects.toThrow(
      'Solo se pueden eliminar actividades pendientes o rechazadas',
    );
    expect(remove).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
  });

  it('la rechazada de otro participante responde 403', async () => {
    const { svc, later, remove } = build(ActivityStatus.REJECTED);
    await expect(svc.remove('act1', 'otro', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(ForbiddenException);
    expect(remove).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
  });

  it('la rechazada de un reto cerrado responde 400 antes del chequeo de dueño', async () => {
    const closed = { ...challenge, status: ChallengeStatus.COMPLETED };
    const { svc, remove } = build(ActivityStatus.REJECTED, closed);
    await expect(svc.remove('act1', 'otro', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.remove('act1', 'u1', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(BadRequestException);
    expect(remove).not.toHaveBeenCalled();
  });

  it('retirar decide con el estado releído bajo el lock', async () => {
    const { prisma, svc, remove, later } = build(ActivityStatus.REJECTED);
    const base = { id: 'act1', challengeId: 'c1', userId: 'u1', challenge, photos: [] };
    // Fuera del lock se ve REJECTED; adentro ya está VALIDATED
    (prisma as unknown as { dailyActivity: { findUnique: jest.Mock } }).dailyActivity.findUnique
      .mockResolvedValueOnce({ ...base, status: ActivityStatus.REJECTED })
      .mockResolvedValueOnce({ ...base, status: ActivityStatus.VALIDATED });
    await expect(svc.remove('act1', 'u1', UserRole.PARTICIPANT)).rejects.toBeInstanceOf(ForbiddenException);
    expect(remove).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
  });
});

describe('ActivitiesService.myCalendar (calendario propio, solo lectura)', () => {
  function build(opts: { challenge?: unknown; enrolled?: boolean; many?: unknown[] } = {}) {
    const found = opts.challenge === undefined ? challenge : opts.challenge;
    const findMany = jest.fn().mockResolvedValue(opts.many ?? []);
    const writes = { create: jest.fn(), update: jest.fn(), delete: jest.fn() };
    const prisma = withLocks({
      challenge: { findUnique: jest.fn().mockResolvedValue(found) },
      challengeParticipant: {
        findUnique: jest.fn().mockResolvedValue(opts.enrolled === false ? null : { id: 'p1' }),
      },
      dailyActivity: { findMany, ...writes },
    } as unknown as PrismaService);
    return { svc: service(prisma), findMany, writes };
  }

  it('404 si el reto no existe', async () => {
    const { svc } = build({ challenge: null });
    await expect(svc.myCalendar('u1', 'c1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('403 "No participas en este reto" si el usuario no está inscrito', async () => {
    const { svc, findMany } = build({ enrolled: false });
    const err = await svc.myCalendar('u1', 'c1').catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.message).toBe('No participas en este reto');
    expect(findMany).not.toHaveBeenCalled();
  });

  it('consulta solo las actividades del usuario del JWT en ese reto, sin fotos ni usuario', async () => {
    const { svc, findMany } = build();
    await svc.myCalendar('u1', 'c1');
    const args = findMany.mock.calls[0][0];
    expect(args.where).toEqual({ challengeId: 'c1', userId: 'u1' });
    expect(args.select.photos).toBeUndefined();
    expect(args.select.user).toBeUndefined();
    expect(args.include).toBeUndefined();
  });

  it('responde para un reto en cualquier estado y no escribe nada', async () => {
    for (const status of [ChallengeStatus.DRAFT, ChallengeStatus.ACTIVE, ChallengeStatus.COMPLETED]) {
      const { svc, writes } = build({ challenge: { ...challenge, status } });
      const cal = await svc.myCalendar('u1', 'c1');
      expect(cal.challengeId).toBe('c1');
      expect(cal.status).toBe(status);
      expect(cal.days).toHaveLength(31);
      expect(writes.create).not.toHaveBeenCalled();
      expect(writes.update).not.toHaveBeenCalled();
      expect(writes.delete).not.toHaveBeenCalled();
    }
  });
});
