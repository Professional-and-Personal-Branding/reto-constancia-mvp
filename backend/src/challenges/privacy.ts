/*
 * Proyección por rol de las lecturas de retos y resultados (spec challenge-lifecycle,
 * challenge-scoring y challenge-finance, cambio participant-data-privacy).
 * El admin recibe todo; un participante nunca recibe el email ni el pago de otra persona.
 * Las filas se arman con listas blancas: una columna nueva no se filtra por omisión.
 */
import { UserRole } from '@prisma/client';

import { JwtPayload } from '../auth/auth.service';
import type { ChallengeWithParticipants } from './challenges.service';
import { participantPaymentStatus, toMoney } from './finance.service';
import type { ParticipantPaymentStatus } from './finance.service';
import type {
  ChallengeAwardResult,
  ChallengeResults,
  ParticipantRanking,
} from './results.service';

type ParticipantRow = ChallengeWithParticipants['participants'][number];

const OWN_FIELDS = [
  'paid',
  'paidAt',
  'amountPaid',
  'paymentProofUploadedAt',
  'joinedAt',
] as const;
const RANK_FIELDS = [
  'userId',
  'name',
  'validatedDays',
  'pendingDays',
  'rejectedDays',
  'totalKm',
  'score',
  'qualified',
] as const;
const AWARD_FIELDS = ['userId', 'name', 'awardedAt', 'notes'] as const;

/**
 * Inscripción propia de quien consulta, más `paymentStatus` derivado en el servidor (cambio
 * payment-reconciliation). Nunca incluye la URL ni el id del comprobante.
 */
export type MyParticipation = Pick<ParticipantRow, (typeof OWN_FIELDS)[number]> & {
  hasPaymentProof: boolean;
  paymentStatus: ParticipantPaymentStatus;
};

/** Fila de inscripción que recibe el admin: dice si hay comprobante, nunca dónde está. */
export type AdminParticipantRow<T> = Omit<T, 'paymentProofUrl' | 'paymentProofCloudinaryId'> & {
  hasPaymentProof: boolean;
};

/** Única proyección de una fila de inscripción hacia la API (spec challenge-lifecycle). */
export function toAdminParticipantRow<
  T extends { paymentProofUrl: string | null; paymentProofCloudinaryId: string | null },
>(participant: T): AdminParticipantRow<T> {
  const { paymentProofUrl, paymentProofCloudinaryId, ...rest } = participant;
  void paymentProofCloudinaryId;
  return { ...rest, hasPaymentProof: paymentProofUrl != null };
}
export type PublicRankingRow = Pick<ParticipantRanking, (typeof RANK_FIELDS)[number]>;
export type PublicAwardRow = Pick<ChallengeAwardResult, (typeof AWARD_FIELDS)[number]>;

/** Admin: el reto con las filas proyectadas más `me`. Participante: sin `participants`, con `me`. */
export type ChallengeView<C extends ChallengeWithParticipants> = Omit<C, 'participants'> & {
  participants?: AdminParticipantRow<ParticipantRow>[];
  me: MyParticipation | null;
};

export type PublicChallengeResults = Omit<
  ChallengeResults,
  'ranking' | 'tiedAtTop' | 'winners' | 'awards'
> & {
  ranking: PublicRankingRow[];
  tiedAtTop: PublicRankingRow[];
  winners: PublicRankingRow[];
  awards: PublicAwardRow[];
};

function pick<T, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const key of keys) out[key] = source[key];
  return out;
}

export const isAdmin = (user: JwtPayload): boolean => user.role === UserRole.ADMIN;

export function myParticipation(
  participants: ParticipantRow[],
  userId: string,
  fee: Parameters<typeof toMoney>[0],
): MyParticipation | null {
  const own = participants.find((p) => p.userId === userId);
  if (!own) return null;
  const paymentStatus = participantPaymentStatus(
    toMoney(fee),
    own.paid,
    own.paid ? toMoney(own.amountPaid) : 0,
    own.paidAt,
    own.paymentProofUrl,
    own.paymentProofUploadedAt,
  );
  return { ...pick(own, OWN_FIELDS), hasPaymentProof: own.paymentProofUrl != null, paymentStatus };
}

export function projectChallengeForViewer<C extends ChallengeWithParticipants>(
  challenge: C,
  user: JwtPayload,
): ChallengeView<C> {
  const me = myParticipation(challenge.participants, user.sub, challenge.feePerParticipant);
  const { participants, ...rest } = challenge;
  if (isAdmin(user)) return { ...rest, participants: participants.map(toAdminParticipantRow), me };
  return { ...rest, me };
}

export function projectResultsForViewer(
  results: ChallengeResults,
  user: JwtPayload,
): ChallengeResults | PublicChallengeResults {
  if (isAdmin(user)) return results;
  const row = (r: ParticipantRanking): PublicRankingRow => pick(r, RANK_FIELDS);
  return {
    ...results,
    ranking: results.ranking.map(row),
    tiedAtTop: results.tiedAtTop.map(row),
    winners: results.winners.map(row),
    awards: results.awards.map((a): PublicAwardRow => pick(a, AWARD_FIELDS)),
  };
}
