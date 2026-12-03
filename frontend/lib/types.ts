export type UserRole = 'PARTICIPANT' | 'ADMIN';

export type ChallengeStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED';

export type TiebreakRule = 'DRAW' | 'TOTAL_KM' | 'SHARE_ALL';

export type ExerciseType =
  | 'RUNNING'
  | 'ELLIPTICAL'
  | 'TREADMILL'
  | 'CYCLING'
  | 'OTHER';

export type ActivityStatus = 'PENDING' | 'VALIDATED' | 'REJECTED';

export type PhotoType = 'ACTIVITY' | 'HEART_RATE' | 'METRICS';

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse {
  user: SafeUser;
  tokens: AuthTokens;
}

export interface Challenge {
  id: string;
  name: string;
  month: number;
  year: number;
  startDate: string;
  endDate: string;
  validDays: number[];
  minHeartRateMinutes: number;
  feePerParticipant: string;
  /** Presupuesto fijado a mano; null = automático (cuota × inscritos) */
  budgetTotal: string | null;
  currency: string;
  prizeDescription: string | null;
  status: ChallengeStatus;
  /** Reglas de puntaje (spec challenge-scoring). Defaults: 1 / 0 / 0 / 2 / DRAW */
  pointsPerValidatedDay: number;
  pointsPerKm: string;
  minValidatedDaysToQualify: number;
  maxWinners: number;
  tiebreakRule: TiebreakRule;
  /** Inscritos con email y pago: solo llega al ADMIN (cambio participant-data-privacy) */
  participants?: ChallengeParticipant[];
  /** Inscripción propia de quien consulta; null si no está inscrito */
  me?: MyParticipation | null;
}

/** Datos de pago propios: lo único de la inscripción que recibe un participante */
export type MyPaymentStatus = 'pending' | 'in_review' | 'partial' | 'paid';

export interface MyParticipation {
  /** Estado de pago propio calculado por el servidor (cambio payment-reconciliation) */
  paymentStatus: MyPaymentStatus;
  paid: boolean;
  paidAt: string | null;
  amountPaid: string | null;
  /** Hay un comprobante guardado; su enlace se pide aparte y vence */
  hasPaymentProof: boolean;
  paymentProofUploadedAt: string | null;
  joinedAt: string;
}

export interface ChallengeParticipant {
  id: string;
  challengeId: string;
  userId: string;
  paid: boolean;
  paidAt: string | null;
  amountPaid: string | null;
  hasPaymentProof: boolean;
  paymentProofUploadedAt: string | null;
  joinedAt: string;
  user: { id: string; name: string; email: string };
}

export interface ActivityPhoto {
  id: string;
  url: string;
  cloudinaryId: string;
  type: PhotoType;
  uploadedAt: string;
  /** La eligió privada al subirla: `url` no la abre */
  isPrivate: boolean;
  /** Miniatura para mostrarla; en las privadas es un enlace que vence */
  thumbUrl: string;
}

/** Un rechazo del historial de la actividad (sin la identidad del admin) */
export interface ActivityRejection {
  reason: string;
  rejectedAt: string;
}

export interface DailyActivity {
  id: string;
  challengeId: string;
  userId: string;
  date: string;
  exerciseType: ExerciseType;
  durationMinutes: number;
  distanceKm: string | null;
  avgHeartRate: number | null;
  hasHeartRateProof: boolean;
  /** Minutos de registro de FC según la captura (regla minHeartRateMinutes) */
  heartRateMinutes: number | null;
  notes: string | null;
  status: ActivityStatus;
  rejectionReason: string | null;
  /** Nota del admin cuando validó con override una actividad que no cumple la regla de FC */
  validationNote: string | null;
  /** Derivado por la API: cumple la regla de FC del reto */
  heartRateCompliant: boolean;
  validatedAt: string | null;
  createdAt: string;
  photos: ActivityPhoto[];
  /** Historial de rechazos, el más antiguo primero (cambio resubmit-rejected-activity-2) */
  rejections?: ActivityRejection[];
  /** Cuántas veces el dueño corrigió y reenvió la actividad */
  resubmissionCount?: number;
  user?: { id: string; name: string; email: string };
  /** Reto de la actividad (la cola de validación muestra el nombre y marca los cerrados) */
  challenge?: { name: string; status: ChallengeStatus; minHeartRateMinutes: number };
}

export interface ParticipantRanking {
  userId: string;
  name: string;
  /** Solo para el ADMIN */
  email?: string;
  /** Puntaje según las reglas del reto y si califica para ganar */
  score: number;
  qualified: boolean;
  validatedDays: number;
  pendingDays: number;
  rejectedDays: number;
  totalKm: number;
  /** Solo para el ADMIN */
  paid?: boolean;
}

export interface ChallengeAward {
  userId: string;
  name: string;
  /** Solo para el ADMIN */
  email?: string;
  awardedAt: string;
  notes: string | null;
}

export interface ChallengeResults {
  challengeId: string;
  challengeName: string;
  status: ChallengeStatus;
  totalValidDays: number;
  ranking: ParticipantRanking[];
  topScore: number;
  tiedAtTop: ParticipantRanking[];
  winners: ParticipantRanking[];
  awards: ChallengeAward[];
  drawNeeded: boolean;
  notes: string[];
  /** Reparto del presupuesto entre ganadores (informativo) */
  payout: ChallengePayout;
}

export interface ChallengePayout {
  pot: number;
  winnersCount: number;
  perWinner: number;
  monetary: boolean;
}

export type PaymentState = 'paid' | 'partial' | 'unpaid';

export interface ParticipantFinance {
  userId: string;
  name: string;
  email: string;
  state: PaymentState;
  amountPaid: number;
  paidAt: string | null;
  /** Comprobante guardado que ningún pago registrado cubre */
  proofToReview: boolean;
  proofUploadedAt: string | null;
}

export interface ChallengeFinance {
  challengeId: string;
  challengeName: string;
  currency: string;
  feePerParticipant: number;
  /** Presupuesto efectivo (el fijado a mano o cuota × inscritos) */
  budgetTotal: number;
  budgetMode: 'auto' | 'manual';
  participantsTotal: number;
  counts: { paid: number; partial: number; unpaid: number };
  /** Participantes con un comprobante por revisar */
  proofsToReview: number;
  expectedTotal: number;
  collectedTotal: number;
  pendingTotal: number;
  budgetCovered: boolean;
  budgetDelta: number;
  participants: ParticipantFinance[];
}

export type UploadPurpose = 'activity' | 'payment-proof';

export type PhotoVisibility = 'private' | 'public';

export interface CloudinarySignature {
  signature: string;
  timestamp: number;
  apiKey: string;
  cloudName: string;
  /** Carpeta derivada por el servidor: <base>/<reto>/<usuario>/<propósito> */
  folder: string;
  uploadUrl: string;
  /** Formatos firmados; se reenvían tal cual en allowed_formats */
  allowedFormats: string;
  maxBytes: number;
  local?: boolean;
  /** Solo archivos privados: tipo de entrega firmado; se reenvía tal cual en `type` */
  type?: 'authenticated';
  /** Solo fotos privadas: derivadas firmadas; se reenvían tal cual en `eager` */
  eager?: string;
}

export interface ImportPreviewRow {
  row: number;
  data: Record<string, unknown>;
  errors: string[];
  warnings: string[];
  valid: boolean;
}

export interface ImportPreviewResult {
  summary: { total: number; valid: number; invalid: number; warnings: number };
  rows: ImportPreviewRow[];
}

export interface ImportCommitResult {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  usersCreated: number;
  participantsCreated: number;
  errors: { row: number; message: string }[];
}

/** GET /import/sheet/status (spec google-sheets-import) */
export interface SheetStatus {
  configured: boolean;
  readable: boolean;
  reason?: 'not_configured' | 'not_shared' | 'not_found' | 'invalid_range' | 'api_error';
  message?: string;
  title?: string;
  sheets?: string[];
  range?: string;
  rowCount?: number;
}

/** Resumen previo al cierre (spec challenge-lifecycle, cambio assisted-challenge-close). */
export interface ClosePreviewWinner {
  userId: string;
  name: string;
  score: number;
  totalKm: number;
}

export interface ClosePreview {
  challengeId: string;
  challengeName: string;
  currency: string;
  feePerParticipant: number;
  pendingActivities: {
    count: number;
    items: { id: string; userId: string; userName: string; date: string }[];
  };
  proofsToReview: { userId: string; name: string; paymentProofUploadedAt: string | null }[];
  unpaid: { userId: string; name: string; state: 'unpaid' | 'partial'; amountPaid: number }[];
  drawNeeded: boolean;
  guaranteedWinners: ClosePreviewWinner[];
  drawCandidates: ClosePreviewWinner[];
  drawSeats: number;
  /** Proyección: al cerrar se vuelve a calcular */
  payout: { pot: number; winnersCount: number; perWinner: number; monetary: boolean };
}

// ----- Calendario propio (GET /activities/me/calendar; spec participant-calendar) -----

export interface CalendarActivity {
  id: string;
  status: ActivityStatus;
  exerciseType: ExerciseType;
  durationMinutes: number;
  distanceKm: string | null;
  heartRateMinutes: number | null;
  heartRateCompliant: boolean;
  rejectionReason: string | null;
}

export interface CalendarDay {
  /** Día calendario `YYYY-MM-DD` */
  date: string;
  /** Lo decide el servidor con las mismas reglas del registro; la web no lo recalcula */
  valid: boolean;
  activity: CalendarActivity | null;
}

export interface CalendarSummary {
  validDaysTotal: number;
  registered: number;
  validated: number;
  pending: number;
  rejected: number;
}

export interface MyCalendar {
  challengeId: string;
  status: ChallengeStatus;
  startDate: string;
  endDate: string;
  validDays: number[];
  days: CalendarDay[];
  summary: CalendarSummary;
}

/** Un usuario inscrito (o ya inscrito) por la inscripción en bloque */
export interface EnrollmentRow {
  userId: string;
  name: string;
  email: string;
}

/** Un usuario que la inscripción en bloque omitió, con su motivo */
export interface EnrollmentSkip {
  userId: string;
  reason: 'NOT_FOUND' | 'INACTIVE';
  message: string;
}

/** Respuesta de POST /challenges/:id/participants/bulk */
export interface BulkEnrollResult {
  enrolled: EnrollmentRow[];
  alreadyEnrolled: EnrollmentRow[];
  skipped: EnrollmentSkip[];
}

/** Reglas que copia una renovación (GET /challenges/:id/renewal-preview) */
export interface RenewalRules {
  validDays: number[];
  minHeartRateMinutes: number;
  feePerParticipant: string;
  budgetTotal: string | null;
  budgetMode: 'auto' | 'manual';
  currency: string;
  prizeDescription: string | null;
  pointsPerValidatedDay: number;
  pointsPerKm: string;
  minValidatedDaysToQualify: number;
  maxWinners: number;
  tiebreakRule: TiebreakRule;
}

/** Vista previa de la renovación mensual de un reto */
export interface RenewalPreview {
  source: { id: string; name: string; month: number; year: number; status: ChallengeStatus };
  target: { month: number; year: number; name: string; startDate: string; endDate: string };
  rules: RenewalRules;
  participants: {
    toCopy: EnrollmentRow[];
    skipped: (EnrollmentRow & { reason: 'INACTIVE'; message: string })[];
  };
  existing: { id: string; name: string; status: ChallengeStatus } | null;
}

/** Respuesta de POST /challenges/:id/renew */
export interface RenewResult {
  challenge: { id: string; name: string; month: number; year: number; status: ChallengeStatus };
  participants: { enrolled: EnrollmentRow[]; skipped: EnrollmentSkip[] };
}

/** Respuesta de PATCH /challenges/:id/participants/payments (pagos en lote) */
export interface BulkPaymentEntry {
  userId: string;
  name: string;
  email: string;
  amountPaid: number;
}

export interface BulkPaymentResult {
  feePerParticipant: number;
  currency: string;
  marked: BulkPaymentEntry[];
  alreadyPaid: BulkPaymentEntry[];
  excluded: (BulkPaymentEntry & { reason: 'PARTIAL' | 'DIFFERENT_AMOUNT' })[];
  skipped: { userId: string; reason: 'NOT_ENROLLED'; message: string }[];
}
