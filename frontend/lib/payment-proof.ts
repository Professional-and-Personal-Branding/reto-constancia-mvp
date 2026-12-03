/*
 * Abrir un comprobante de pago con el enlace temporal que entrega la API (spec challenge-finance).
 * La pestaña se abre en el mismo clic, sin `opener`, y recién después se pide el enlace.
 */
export const PROOF_ERROR_MESSAGE = 'No se pudo abrir el comprobante. Intenta de nuevo.';

export interface ProofLink {
  url: string;
  expiresAt: string | null;
}

/** Lo que se usa de la pestaña nueva. */
export interface ProofTab {
  opener: unknown;
  location: { replace(url: string): void };
  close(): void;
}

export type OpenProofResult =
  | { status: 'opened' }
  /** El navegador bloqueó la pestaña: se ofrece el enlace ya emitido */
  | { status: 'blocked'; url: string }
  | { status: 'error' };

export async function openPaymentProof(
  path: string,
  request: (path: string) => Promise<ProofLink>,
  openTab: () => ProofTab | null = () => window.open('', '_blank'),
): Promise<OpenProofResult> {
  // Antes del primer await: la activación del clic sigue vigente y no se bloquea la pestaña
  const tab = openTab();
  if (tab) tab.opener = null;
  try {
    const { url } = await request(path);
    if (!tab) return { status: 'blocked', url };
    tab.location.replace(url);
    return { status: 'opened' };
  } catch {
    tab?.close();
    return { status: 'error' };
  }
}
