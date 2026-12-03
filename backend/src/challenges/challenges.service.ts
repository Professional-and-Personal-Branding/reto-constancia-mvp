import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityStatus, Challenge, ChallengeStatus, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { CreateChallengeDto } from './dto/create-challenge.dto';
import { UpdateChallengeDto } from './dto/update-challenge.dto';
import { MarkPaymentDto } from './dto/mark-payment.dto';
import { PaymentProofDto } from './dto/payment-proof.dto';
import { ProofAccess, UploadService } from '../upload/upload.service';
import { canonicalDeliveryUrl } from '../upload/upload-policy';
import { toAdminParticipantRow } from './privacy';
import { CLOSER_TX, LockMode, lockChallenge, withChallengeLock } from './challenge-lock';
import { ResultsService } from './results.service';
import type { ParticipantRanking } from './results.service';
import { computeFinance, computePayout, PaymentState, ChallengePayout, proofToReview, round2, toMoney } from './finance.service';
import { AUTO_DRAW_NOTE } from './scoring';
import { enrollMany, EnrollManyResult, EnrollmentRow, EnrollmentSkip, USER_INACTIVE_MESSAGE } from './enrollment';
import {
  dateOnly,
  monthPeriod,
  nextMonth,
  renewableRules,
  RenewableRules,
  RENEW_DRAFT_MESSAGE,
  suggestedName,
} from './renewal';
import { buildChallengeCsv, ExportParticipant, exportFilename } from './challenge-export';

/** Inscritos con su usuario, tal como los leen el detalle y la lista de retos activos. */
export const participantsInclude = {
  participants: {
    include: { user: { select: { id: true, name: true, email: true } } },
  },
} satisfies Prisma.ChallengeInclude;

/** Reto con sus inscritos completos (datos de pago incluidos): vista interna y de admin. */
export type ChallengeWithParticipants = Prisma.ChallengeGetPayload<{
  include: typeof participantsInclude;
}>;

const CLOSED_MESSAGE = 'No se puede modificar un reto cerrado';

/** Respuesta de los pagos en lote: cada id pedido aparece en exactamente una lista. */
export interface BulkPaymentEntry {
  userId: string;
  name: string;
  email: string;
  amountPaid: number;
}
export interface BulkPaymentsResult {
  feePerParticipant: number;
  currency: string;
  marked: BulkPaymentEntry[];
  alreadyPaid: BulkPaymentEntry[];
  excluded: (BulkPaymentEntry & { reason: 'PARTIAL' | 'DIFFERENT_AMOUNT' })[];
  skipped: { userId: string; reason: 'NOT_ENROLLED'; message: string }[];
}

/** Lo que implica cerrar un reto activo (spec challenge-lifecycle: close preview). */
export interface ClosePreview {
  challengeId: string;
  challengeName: string;
  currency: string;
  feePerParticipant: number;
  pendingActivities: { count: number; items: { id: string; userId: string; userName: string; date: Date }[] };
  proofsToReview: { userId: string; name: string; paymentProofUploadedAt: Date | null }[];
  unpaid: { userId: string; name: string; state: Exclude<PaymentState, 'paid'>; amountPaid: number }[];
  drawNeeded: boolean;
  guaranteedWinners: PreviewWinner[];
  drawCandidates: PreviewWinner[];
  drawSeats: number;
  /** Proyección: el cierre vuelve a calcular bajo su propio lock */
  payout: ChallengePayout;
}

export interface PreviewWinner {
  userId: string;
  name: string;
  score: number;
  totalKm: number;
}

/** Vista previa de la renovación (spec challenge-renewal). */
export interface RenewalPreview {
  source: { id: string; name: string; month: number; year: number; status: ChallengeStatus };
  target: { month: number; year: number; name: string; startDate: string; endDate: string };
  rules: RenewableRules & { budgetMode: 'auto' | 'manual' };
  participants: {
    toCopy: EnrollmentRow[];
    skipped: (EnrollmentRow & { reason: 'INACTIVE'; message: string })[];
  };
  existing: { id: string; name: string; status: ChallengeStatus } | null;
}

export interface RenewResult {
  challenge: Challenge;
  participants: { enrolled: EnrollmentRow[]; skipped: EnrollmentSkip[] };
}

const PENDING_PREVIEW_LIMIT = 50;

function previewWinner(r: ParticipantRanking): PreviewWinner {
  return { userId: r.userId, name: r.name, score: r.score, totalKm: r.totalKm };
}

/** Pedir de nuevo el cierre (solo `status: COMPLETED`, el resto sin definir) no cambia nada. */
function onlyClosing(dto: UpdateChallengeDto): boolean {
  return Object.entries(dto).every(
    ([key, value]) => value === undefined || (key === 'status' && value === ChallengeStatus.COMPLETED),
  );
}

@Injectable()
export class ChallengesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadService,
    private readonly results: ResultsService,
  ) {}

  async create(dto: CreateChallengeDto): Promise<Challenge> {
    const exists = await this.prisma.challenge.findUnique({
      where: { month_year: { month: dto.month, year: dto.year } },
    });
    if (exists) {
      throw new ConflictException(
        `Ya existe un reto para ${dto.month}/${dto.year}`,
      );
    }

    assertValidPeriod(new Date(dto.startDate), new Date(dto.endDate));

    return this.prisma.challenge.create({
      data: {
        name: dto.name,
        month: dto.month,
        year: dto.year,
        startDate: new Date(dto.startDate),
        endDate: new Date(dto.endDate),
        validDays: dto.validDays ?? [1, 2, 3, 4, 5, 6],
        minHeartRateMinutes: dto.minHeartRateMinutes ?? 20,
        feePerParticipant: dto.feePerParticipant ?? 0,
        // Sin monto = presupuesto automático (cuota × inscritos), ver effectiveBudget
        budgetTotal: dto.budgetTotal ?? null,
        currency: dto.currency ?? 'BOB',
        prizeDescription: dto.prizeDescription,
        // Reglas de puntaje: undefined deja el default del modelo (spec challenge-scoring)
        pointsPerValidatedDay: dto.pointsPerValidatedDay,
        pointsPerKm: dto.pointsPerKm,
        minValidatedDaysToQualify: dto.minValidatedDaysToQualify,
        maxWinners: dto.maxWinners,
        tiebreakRule: dto.tiebreakRule,
      },
    });
  }

  findAll() {
    return this.prisma.challenge.findMany({
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      include: { _count: { select: { participants: true, activities: true } } },
    });
  }

  /**
   * Todos los retos ACTIVE (puede haber varios a la vez), del más reciente al más antiguo,
   * con `isParticipant` calculado para el usuario que consulta.
   */
  async findActiveList(userId?: string) {
    const list = await this.prisma.challenge.findMany({
      where: { status: ChallengeStatus.ACTIVE },
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
      include: participantsInclude,
    });
    return list.map((challenge) => ({
      ...challenge,
      isParticipant:
        !!userId && challenge.participants.some((p) => p.userId === userId),
    }));
  }

  /**
   * Reto activo "por defecto" para el usuario: el más reciente en el que participa;
   * si no participa en ninguno, el activo más reciente; si no hay activos, null.
   */
  async findActive(userId?: string) {
    const list = await this.findActiveList(userId);
    if (list.length === 0) return null;
    const chosen = list.find((c) => c.isParticipant) ?? list[0];
    const { isParticipant, ...challenge } = chosen;
    void isParticipant;
    return challenge;
  }

  /**
   * Transición de ciclo de vida DRAFT -> ACTIVE. Idempotente si ya está activo.
   * Un reto COMPLETED no puede reactivarse. Varios retos pueden estar activos a la vez.
   */
  async activate(id: string): Promise<Challenge> {
    const challenge = await this.prisma.challenge.findUnique({ where: { id } });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    if (challenge.status === ChallengeStatus.ACTIVE) return challenge;
    if (challenge.status === ChallengeStatus.COMPLETED) {
      throw new BadRequestException('Un reto cerrado no puede reactivarse');
    }
    return withChallengeLock(this.prisma, async (tx) => {
      const locked = await lockChallenge(tx, id, 'update');
      if (locked.status === ChallengeStatus.COMPLETED) {
        throw new BadRequestException('Un reto cerrado no puede reactivarse');
      }
      return tx.challenge.update({ where: { id }, data: { status: ChallengeStatus.ACTIVE } });
    });
  }

  async findOne(id: string) {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id },
      include: participantsInclude,
    });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    return challenge;
  }

  async update(id: string, dto: UpdateChallengeDto): Promise<Challenge> {
    // Sin las inscripciones: la respuesta de un cambio sin efecto no las lleva
    const { participants, ...found } = await this.findOne(id);
    void participants;
    let current: Challenge = found;
    // Activar vía PATCH pasa por las mismas reglas de ciclo de vida que POST :id/activate
    if (dto.status === ChallengeStatus.ACTIVE) {
      current = await this.activate(id);
    }
    // Un reto cerrado es definitivo: ni reglas, ni fechas, ni volver a borrador. Cambiarlo
    // reescribiría su ranking final y sus ganadores. La premiación sigue permitida (awards).
    if (current.status === ChallengeStatus.COMPLETED) {
      // Volver a pedir el cierre (POST :id/close) es idempotente: no cambia nada
      if (onlyClosing(dto)) return current;
      throw new BadRequestException(CLOSED_MESSAGE);
    }
    // Cerrar pasa siempre por el mismo paso (spec challenge-lifecycle), sin mezclar otros cambios
    if (dto.status === ChallengeStatus.COMPLETED) {
      if (!onlyClosing(dto)) {
        throw new BadRequestException('Para cerrar el reto envía solo el estado');
      }
      return this.close(id);
    }
    // El período resultante combina lo nuevo con lo guardado, con la misma regla que al crear
    if (dto.startDate !== undefined || dto.endDate !== undefined) {
      assertValidPeriod(
        new Date(dto.startDate ?? current.startDate),
        new Date(dto.endDate ?? current.endDate),
      );
    }
    const data: Prisma.ChallengeUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.startDate !== undefined) data.startDate = new Date(dto.startDate);
    if (dto.endDate !== undefined) data.endDate = new Date(dto.endDate);
    if (dto.validDays !== undefined) data.validDays = dto.validDays;
    if (dto.minHeartRateMinutes !== undefined)
      data.minHeartRateMinutes = dto.minHeartRateMinutes;
    if (dto.feePerParticipant !== undefined)
      data.feePerParticipant = dto.feePerParticipant;
    if (dto.budgetTotal !== undefined) data.budgetTotal = dto.budgetTotal;
    if (dto.currency !== undefined) data.currency = dto.currency;
    if (dto.prizeDescription !== undefined)
      data.prizeDescription = dto.prizeDescription;
    if (dto.pointsPerValidatedDay !== undefined)
      data.pointsPerValidatedDay = dto.pointsPerValidatedDay;
    if (dto.pointsPerKm !== undefined) data.pointsPerKm = dto.pointsPerKm;
    if (dto.minValidatedDaysToQualify !== undefined)
      data.minValidatedDaysToQualify = dto.minValidatedDaysToQualify;
    if (dto.maxWinners !== undefined) data.maxWinners = dto.maxWinners;
    if (dto.tiebreakRule !== undefined) data.tiebreakRule = dto.tiebreakRule;
    if (dto.status !== undefined && dto.status !== ChallengeStatus.ACTIVE) {
      data.status = dto.status;
    }

    if (Object.keys(data).length === 0) return current;
    // Bajo lock exclusivo: un cambio de reglas que leyó ACTIVE no puede caer después del cierre
    // (spec challenge-lifecycle). Si otro cierre ganó la carrera, pedir el cierre sigue siendo
    // idempotente y cualquier otro cambio se rechaza.
    return withChallengeLock(this.prisma, async (tx) => {
      const locked = await lockChallenge(tx, id, 'update');
      if (locked.status === ChallengeStatus.COMPLETED) {
        if (onlyClosing(dto)) return tx.challenge.findUniqueOrThrow({ where: { id } });
        throw new BadRequestException(CLOSED_MESSAGE);
      }
      return tx.challenge.update({ where: { id }, data });
    });
  }

  /**
   * Corre una escritura que depende del estado del reto bajo su lock y la rechaza si el reto
   * ya está cerrado (spec challenge-lifecycle: writes serialized with closing).
   */
  private writeWhileOpen<T>(
    challengeId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    mode: LockMode = 'share',
  ): Promise<T> {
    return withChallengeLock(this.prisma, async (tx) => {
      const locked = await lockChallenge(tx, challengeId, mode);
      if (locked.status === ChallengeStatus.COMPLETED) throw new BadRequestException(CLOSED_MESSAGE);
      return fn(tx);
    });
  }

  // ----- Participants -----

  async addParticipant(challengeId: string, userId: string) {
    const [challenge, user] = await Promise.all([
      this.prisma.challenge.findUnique({ where: { id: challengeId } }),
      this.prisma.user.findUnique({ where: { id: userId } }),
    ]);
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    if (!user) throw new NotFoundException('Usuario no encontrado');
    if (!user.active) throw new BadRequestException(USER_INACTIVE_MESSAGE);
    if (challenge.status === ChallengeStatus.COMPLETED) {
      throw new BadRequestException('No se puede modificar un reto cerrado');
    }

    try {
      const created = await this.writeWhileOpen(challengeId, (tx) =>
        tx.challengeParticipant.create({
          data: { challengeId, userId },
          include: { user: { select: { id: true, name: true, email: true } } },
        }),
      );
      return toAdminParticipantRow(created);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        throw new ConflictException('El usuario ya participa en este reto');
      }
      throw e;
    }
  }

  /**
   * Inscribe a varios usuarios en una sola transacción bajo el lock del reto (spec
   * challenge-enrollment): un reto cerrado rechaza todo con 400; los problemas por usuario no
   * fallan el resto y quedan en `skipped`.
   */
  bulkAddParticipants(challengeId: string, userIds: string[]): Promise<EnrollManyResult> {
    return this.writeWhileOpen(challengeId, (tx) => enrollMany(tx, challengeId, userIds));
  }

  // ----- Renovación mensual (spec challenge-renewal) -----

  /** Reto origen con su plantilla de inscritos; solo se puede renovar uno activo o cerrado. */
  private async loadRenewalSource(id: string) {
    const source = await this.prisma.challenge.findUnique({
      where: { id },
      include: {
        participants: {
          include: { user: { select: { id: true, name: true, email: true, active: true } } },
        },
      },
    });
    if (!source) throw new NotFoundException('Reto no encontrado');
    if (source.status === ChallengeStatus.DRAFT) throw new BadRequestException(RENEW_DRAFT_MESSAGE);
    const target = nextMonth(source.month, source.year);
    return { source, target };
  }

  /** Vista previa de la renovación: solo lectura, sin locks (el `renew` recalcula todo). */
  async renewalPreview(id: string): Promise<RenewalPreview> {
    const { source, target } = await this.loadRenewalSource(id);
    const period = monthPeriod(target.month, target.year);
    const existing = await this.prisma.challenge.findUnique({
      where: { month_year: { month: target.month, year: target.year } },
      select: { id: true, name: true, status: true },
    });
    const byName = [...source.participants].sort((a, b) => a.user.name.localeCompare(b.user.name));
    const person = (p: (typeof byName)[number]) => ({
      userId: p.user.id,
      name: p.user.name,
      email: p.user.email,
    });
    return {
      source: { id: source.id, name: source.name, month: source.month, year: source.year, status: source.status },
      target: {
        ...target,
        name: suggestedName(target.month, target.year),
        startDate: dateOnly(period.startDate),
        endDate: dateOnly(period.endDate),
      },
      rules: { ...renewableRules(source), budgetMode: source.budgetTotal === null ? 'auto' : 'manual' },
      participants: {
        toCopy: byName.filter((p) => p.user.active).map(person),
        skipped: byName
          .filter((p) => !p.user.active)
          .map((p) => ({ ...person(p), reason: 'INACTIVE' as const, message: USER_INACTIVE_MESSAGE })),
      },
      existing: existing ?? null,
    };
  }

  /**
   * Crea el reto del mes siguiente en DRAFT con solo las reglas del origen y, si se pide, copia a
   * sus inscritos activos, todo en una transacción. El origen solo se lee. La unicidad de
   * (mes, año) es la llave de idempotencia: un mes ya ocupado, también por una carrera, da 409.
   */
  async renew(id: string, dto: { name?: string; copyParticipants?: boolean }): Promise<RenewResult> {
    const { source, target } = await this.loadRenewalSource(id);
    const conflict = (existingId: string) =>
      new ConflictException({
        statusCode: 409,
        message: `Ya existe un reto para ${target.month}/${target.year}`,
        error: 'Conflict',
        existingChallengeId: existingId,
      });
    const monthKey = { month_year: { month: target.month, year: target.year } };
    const existing = await this.prisma.challenge.findUnique({ where: monthKey, select: { id: true } });
    if (existing) throw conflict(existing.id);

    const period = monthPeriod(target.month, target.year);
    const name = dto.name?.trim() || suggestedName(target.month, target.year);
    const sourceUserIds = source.participants.map((p) => p.userId);
    try {
      return await withChallengeLock(this.prisma, async (tx) => {
        const challenge = await tx.challenge.create({
          data: {
            ...renewableRules(source),
            name,
            month: target.month,
            year: target.year,
            startDate: period.startDate,
            endDate: period.endDate,
            status: ChallengeStatus.DRAFT,
          },
        });
        const copied = dto.copyParticipants
          ? await enrollMany(tx, challenge.id, sourceUserIds)
          : { enrolled: [], alreadyEnrolled: [], skipped: [] };
        return { challenge, participants: { enrolled: copied.enrolled, skipped: copied.skipped } };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const winner = await this.prisma.challenge.findUnique({ where: monthKey, select: { id: true } });
        if (winner) throw conflict(winner.id);
      }
      throw e;
    }
  }

  async removeParticipant(challengeId: string, userId: string) {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id: challengeId },
    });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    if (challenge.status === ChallengeStatus.COMPLETED) {
      throw new BadRequestException('No se puede modificar un reto cerrado');
    }
    await this.writeWhileOpen(challengeId, (tx) =>
      tx.challengeParticipant.delete({
        where: { challengeId_userId: { challengeId, userId } },
      }),
    );
  }

  /**
   * Registra la cuota del reto a varios participantes a la vez (spec challenge-finance, pagos en
   * lote). Solo se escribe a quien no tiene pago; un pago parcial o de otro monto nunca se
   * sobrescribe. Todo corre bajo el lock del reto y con las inscripciones bloqueadas, así el
   * informe coincide exactamente con lo escrito.
   */
  markPaymentsBulk(challengeId: string, userIds: string[]): Promise<BulkPaymentsResult> {
    const ids = [...new Set(userIds)];
    return withChallengeLock(this.prisma, async (tx) => {
      const locked = await lockChallenge(tx, challengeId, 'share');
      if (locked.status === ChallengeStatus.COMPLETED) throw new BadRequestException(CLOSED_MESSAGE);
      const challenge = await tx.challenge.findUnique({
        where: { id: challengeId },
        select: { feePerParticipant: true, currency: true },
      });
      if (!challenge) throw new NotFoundException('Reto no encontrado');
      const fee = round2(toMoney(challenge.feePerParticipant));
      if (fee <= 0) throw new BadRequestException('Este reto no cobra cuota');

      // Bloquea las inscripciones que se van a clasificar: un pago individual concurrente espera
      await tx.$queryRaw`SELECT id FROM "ChallengeParticipant" WHERE "challengeId" = ${challengeId} AND "userId" = ANY(${ids}::text[]) FOR UPDATE`;
      const rows = await tx.challengeParticipant.findMany({
        where: { challengeId, userId: { in: ids } },
        select: {
          id: true,
          userId: true,
          paid: true,
          amountPaid: true,
          user: { select: { name: true, email: true } },
        },
      });
      const byUser = new Map(rows.map((r) => [r.userId, r]));

      const result: BulkPaymentsResult = {
        feePerParticipant: fee,
        currency: challenge.currency,
        marked: [],
        alreadyPaid: [],
        excluded: [],
        skipped: [],
      };
      const eligible: string[] = [];
      for (const userId of ids) {
        const row = byUser.get(userId);
        if (!row) {
          result.skipped.push({ userId, reason: 'NOT_ENROLLED', message: 'No está inscrito en este reto' });
          continue;
        }
        const entry = { userId, name: row.user.name, email: row.user.email };
        const amount = round2(toMoney(row.amountPaid));
        if (!row.paid) {
          eligible.push(row.id);
          result.marked.push({ ...entry, amountPaid: fee });
        } else if (Math.round(amount * 100) === Math.round(fee * 100)) {
          result.alreadyPaid.push({ ...entry, amountPaid: amount });
        } else {
          result.excluded.push({
            ...entry,
            reason: amount < fee ? 'PARTIAL' : 'DIFFERENT_AMOUNT',
            amountPaid: amount,
          });
        }
      }
      if (eligible.length) {
        await tx.challengeParticipant.updateMany({
          where: { id: { in: eligible } },
          // El comprobante no se toca (spec challenge-finance)
          data: { paid: true, paidAt: new Date(), amountPaid: fee },
        });
      }
      return result;
    });
  }

  async markPayment(
    challengeId: string,
    userId: string,
    dto: MarkPaymentDto,
  ) {
    const challenge = await this.openForPayments(challengeId);
    // Pagado sin monto explícito: se registra la cuota del reto (spec challenge-finance)
    let amountPaid: number | null = null;
    if (dto.paid) {
      amountPaid = dto.amountPaid !== undefined ? dto.amountPaid : Number(challenge.feePerParticipant);
    }
    const updated = await this.writeWhileOpen(challengeId, (tx) => tx.challengeParticipant.update({
      where: { challengeId_userId: { challengeId, userId } },
      data: {
        paid: dto.paid,
        paidAt: dto.paid ? new Date() : null,
        // El comprobante no se toca: lo sube el participante (spec challenge-finance)
        amountPaid,
      },
      include: { user: { select: { id: true, name: true, email: true } } },
    }));
    return toAdminParticipantRow(updated);
  }

  async uploadPaymentProof(
    challengeId: string,
    userId: string,
    dto: PaymentProofDto,
  ) {
    await this.assertPaymentParticipant(challengeId, userId);
    this.uploads.assertOwnedAsset(
      { url: dto.paymentProofUrl, publicId: dto.paymentProofCloudinaryId },
      { challengeId, userId, purpose: 'payment-proof' },
    );
    const { updated, previousId } = await this.writeWhileOpen(challengeId, async (tx) => {
      const previous = await tx.challengeParticipant.findUnique({
        where: { challengeId_userId: { challengeId, userId } },
        select: { paymentProofCloudinaryId: true },
      });
      const saved = await tx.challengeParticipant.update({
        where: { challengeId_userId: { challengeId, userId } },
        data: {
          // Sin la firma de entrega: ningún valor guardado abre el archivo (spec challenge-finance)
          paymentProofUrl: canonicalDeliveryUrl(dto.paymentProofUrl),
          paymentProofCloudinaryId: dto.paymentProofCloudinaryId,
          paymentProofUploadedAt: new Date(),
        },
        include: { user: { select: { id: true, name: true, email: true } } },
      });
      return { updated: saved, previousId: previous?.paymentProofCloudinaryId ?? null };
    });
    // El comprobante anterior es evidencia financiera: se conserva salvo que se active el
    // borrado (spec challenge-finance). Se libera después del commit y sin esperar.
    if (this.uploads.deleteReplacedProofs && previousId && previousId !== dto.paymentProofCloudinaryId) {
      void this.uploads.deleteAssetsLater([previousId]);
    }
    return toAdminParticipantRow(updated);
  }

  /** Enlace al comprobante propio (spec challenge-finance), en cualquier estado del reto. */
  async myPaymentProof(challengeId: string, userId: string): Promise<ProofAccess> {
    const row = await this.proofRow(challengeId, userId);
    if (!row) throw new ForbiddenException('No participas en este reto');
    return this.proofLink(row);
  }

  /** Enlace al comprobante de un participante; la ruta que lo usa es solo para el admin. */
  async participantPaymentProof(challengeId: string, userId: string): Promise<ProofAccess> {
    return this.proofLink(await this.proofRow(challengeId, userId));
  }

  private async proofRow(challengeId: string, userId: string) {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id: challengeId },
      select: { id: true },
    });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    return this.prisma.challengeParticipant.findUnique({
      where: { challengeId_userId: { challengeId, userId } },
      select: { paymentProofUrl: true, paymentProofCloudinaryId: true },
    });
  }

  private proofLink(
    row: { paymentProofUrl: string | null; paymentProofCloudinaryId: string | null } | null,
  ): ProofAccess {
    if (!row?.paymentProofUrl) throw new NotFoundException('No hay comprobante cargado');
    return this.uploads.proofAccess(row.paymentProofUrl, row.paymentProofCloudinaryId);
  }

  /**
   * Para registrar actividad o firmar sus fotos: el reto existe, está activo y el usuario
   * participa. Mismos mensajes y orden que tenía la creación de actividades.
   */
  async assertActiveParticipant(challengeId: string, userId: string) {
    const challenge = await this.prisma.challenge.findUnique({ where: { id: challengeId } });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    if (challenge.status !== ChallengeStatus.ACTIVE) {
      throw new BadRequestException('El reto no está activo');
    }
    await this.assertEnrolled(challengeId, userId);
    return challenge;
  }

  /** Para subir un comprobante: el reto no está cerrado y el usuario participa. */
  async assertPaymentParticipant(challengeId: string, userId: string) {
    const challenge = await this.openForPayments(challengeId);
    await this.assertEnrolled(challengeId, userId);
    return challenge;
  }

  /** El usuario participa en el reto (403 "No participas en este reto"); lo usan escrituras y lecturas propias. */
  async assertEnrolled(challengeId: string, userId: string) {
    const participation = await this.prisma.challengeParticipant.findUnique({
      where: { challengeId_userId: { challengeId, userId } },
    });
    if (!participation) throw new ForbiddenException('No participas en este reto');
  }

  /**
   * Los pagos se cierran con el reto: un reto cerrado no admite pagos ni comprobantes, así lo
   * recaudado (el pote del premio) queda fijo. Un pago tardío se registra en el reto siguiente.
   */
  private async openForPayments(challengeId: string) {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id: challengeId },
      select: { id: true, status: true, feePerParticipant: true },
    });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    if (challenge.status === ChallengeStatus.COMPLETED) {
      throw new BadRequestException('No se puede modificar un reto cerrado');
    }
    return challenge;
  }

  /**
   * Resumen de solo lectura antes de cerrar (spec challenge-lifecycle): pendientes que no
   * contarán, comprobantes sin pago registrado, impagos y la proyección de ganadores y reparto.
   * No toma locks ni escribe: el cierre vuelve a calcular todo bajo el suyo.
   */
  /**
   * Acta del reto cerrado en CSV (spec challenge-export). Solo lee: ranking y premiación
   * guardada de los resultados, estado de pago de las finanzas, ambos del mismo reto.
   */
  async exportCsv(id: string): Promise<{ filename: string; content: string }> {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id },
      include: {
        participants: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    if (challenge.status !== ChallengeStatus.COMPLETED) {
      throw new BadRequestException('Solo se puede exportar el acta de un reto cerrado');
    }

    const results = await this.results.getResults(id);
    const finance = computeFinance(challenge, challenge.participants);
    const payments = new Map(finance.participants.map((p) => [p.userId, p]));
    const awards = new Map(results.awards.map((a) => [a.userId, a]));

    const participants: ExportParticipant[] = results.ranking.map((r) => {
      const payment = payments.get(r.userId);
      const award = awards.get(r.userId);
      return {
        name: r.name,
        email: r.email,
        validatedDays: r.validatedDays,
        pendingDays: r.pendingDays,
        rejectedDays: r.rejectedDays,
        totalKm: r.totalKm,
        score: r.score,
        qualified: r.qualified,
        paymentState: payment?.state ?? 'unpaid',
        amountPaid: payment?.amountPaid ?? 0,
        paidAt: payment?.paidAt ?? null,
        winner: !!award,
        awardNote: award?.notes ?? null,
        prize: award && results.payout.monetary ? results.payout.perWinner : null,
      };
    });

    return {
      filename: exportFilename(challenge.year, challenge.month),
      content: buildChallengeCsv(
        {
          name: challenge.name,
          year: challenge.year,
          month: challenge.month,
          currency: challenge.currency,
          fee: finance.feePerParticipant,
          pot: results.payout.pot,
        },
        participants,
      ),
    };
  }

  async closePreview(id: string): Promise<ClosePreview> {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id },
      include: {
        participants: {
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: { joinedAt: 'asc' },
        },
      },
    });
    if (!challenge) throw new NotFoundException('Reto no encontrado');
    if (challenge.status === ChallengeStatus.DRAFT) {
      throw new BadRequestException('Solo se puede cerrar un reto activo');
    }
    if (challenge.status === ChallengeStatus.COMPLETED) {
      throw new BadRequestException('El reto ya está cerrado');
    }

    const pendingWhere = { challengeId: id, status: ActivityStatus.PENDING };
    const [pendingCount, pendingItems, preview] = await Promise.all([
      this.prisma.dailyActivity.count({ where: pendingWhere }),
      this.prisma.dailyActivity.findMany({
        where: pendingWhere,
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        take: PENDING_PREVIEW_LIMIT,
        select: { id: true, date: true, userId: true, user: { select: { name: true } } },
      }),
      this.results.previewSelection(id),
    ]);

    const finance = computeFinance(challenge, challenge.participants);
    const { selection } = preview;
    const drawSeats = selection.drawSeats ?? 0;

    return {
      challengeId: challenge.id,
      challengeName: challenge.name,
      currency: finance.currency,
      feePerParticipant: finance.feePerParticipant,
      pendingActivities: {
        count: pendingCount,
        items: pendingItems.map((a) => ({ id: a.id, userId: a.userId, userName: a.user.name, date: a.date })),
      },
      proofsToReview: challenge.participants
        .filter((p) =>
          proofToReview(
            toMoney(challenge.feePerParticipant),
            p.paid,
            p.paid ? toMoney(p.amountPaid) : 0,
            p.paidAt,
            p.paymentProofUrl,
            p.paymentProofUploadedAt,
          ),
        )
        .map((p) => ({ userId: p.userId, name: p.user.name, paymentProofUploadedAt: p.paymentProofUploadedAt })),
      unpaid: finance.participants
        .filter((p) => p.state !== 'paid')
        .map((p) => ({
          userId: p.userId,
          name: p.name,
          state: p.state as Exclude<PaymentState, 'paid'>,
          amountPaid: p.amountPaid,
        })),
      drawNeeded: selection.drawNeeded,
      guaranteedWinners: selection.guaranteed.map(previewWinner),
      drawCandidates: (selection.drawPool ?? []).map(previewWinner),
      drawSeats,
      payout: computePayout(preview.collected, selection.guaranteed.length + drawSeats, challenge.feePerParticipant),
    };
  }

  /** Cierra un reto activo (idempotente si ya está cerrado) por el paso común de cierre. */
  async close(id: string): Promise<Challenge> {
    await this.findOne(id); // 404 legible antes de tomar el lock
    await this.closeTx(id);
    return this.prisma.challenge.findUniqueOrThrow({ where: { id } });
  }

  /**
   * Único paso de cierre (spec challenge-lifecycle y challenge-scoring). Toma el lock exclusivo
   * del reto, así espera a las escrituras en curso y bloquea las nuevas:
   * - DRAFT: 400; solo se cierra un reto activo.
   * - Sin premiación manual: cierra un ACTIVE y, si los resultados (calculados dentro de la
   *   transacción) necesitan sorteo, lo hace una sola vez y guarda a todos los ganadores como
   *   awards con la nota reservada. Un COMPLETED se devuelve tal cual (idempotente).
   * - Con premiación manual: valida a los premiados bajo el lock, cierra si estaba activo y
   *   reemplaza las awards (también las del sorteo automático).
   */
  private async closeTx(id: string, manual?: { userIds: string[]; notes?: string }): Promise<void> {
    await withChallengeLock(
      this.prisma,
      async (tx) => {
        const locked = await lockChallenge(tx, id, 'update', CLOSER_TX.lockTimeoutMs);
        if (locked.status === ChallengeStatus.DRAFT) {
          throw new BadRequestException('Solo se puede cerrar un reto activo');
        }

        if (manual) {
          const enrolled = await tx.challengeParticipant.findMany({
            where: { challengeId: id },
            select: { userId: true },
          });
          const participantIds = new Set(enrolled.map((p) => p.userId));
          if (manual.userIds.some((userId) => !participantIds.has(userId))) {
            throw new BadRequestException('Solo se puede premiar a participantes del reto');
          }
          if (locked.status === ChallengeStatus.ACTIVE) {
            await tx.challenge.update({ where: { id }, data: { status: ChallengeStatus.COMPLETED } });
          }
          await tx.challengeAward.deleteMany({ where: { challengeId: id } });
          await tx.challengeAward.createMany({
            data: manual.userIds.map((userId) => ({ challengeId: id, userId, notes: manual.notes })),
          });
          return;
        }

        if (locked.status === ChallengeStatus.COMPLETED) return;
        await tx.challenge.update({ where: { id }, data: { status: ChallengeStatus.COMPLETED } });
        const results = await this.results.computeResults(tx, id);
        if (results.drawNeeded && results.awards.length === 0) {
          // winners ya incluye a los asegurados del desempate por km
          await tx.challengeAward.createMany({
            data: results.winners.map((w) => ({ challengeId: id, userId: w.userId, notes: AUTO_DRAW_NOTE })),
          });
        }
      },
      CLOSER_TX,
    );
  }

  async award(challengeId: string, userIds: string[], notes?: string) {
    await this.findOne(challengeId); // 404 legible antes de tomar el lock
    await this.closeTx(challengeId, { userIds, notes });

    return this.prisma.challengeAward.findMany({
      where: { challengeId },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { awardedAt: 'asc' },
    });
  }

  async listParticipants(challengeId: string) {
    const rows = await this.prisma.challengeParticipant.findMany({
      where: { challengeId },
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true, active: true },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });
    return rows.map(toAdminParticipantRow);
  }

  // ----- Helpers -----

  isValidDay(challenge: Challenge, date: Date): boolean {
    const dayOfWeek = date.getUTCDay(); // 0..6
    return challenge.validDays.includes(dayOfWeek);
  }

  isWithinPeriod(challenge: Challenge, date: Date): boolean {
    return date >= challenge.startDate && date <= challenge.endDate;
  }
}

/** Regla del período de un reto, compartida por la creación y la edición. */
function assertValidPeriod(start: Date, end: Date): void {
  if (start >= end) {
    throw new BadRequestException('startDate debe ser menor que endDate');
  }
}
