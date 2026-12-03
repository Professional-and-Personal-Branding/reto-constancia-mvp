/*
 * Abrir un comprobante de pago con el enlace temporal que entrega la API (spec challenge-finance).
 */
import { openPrivateLink, type OpenLinkResult, type PrivateLink, type PrivateTab } from './private-link.ts';

export const PROOF_ERROR_MESSAGE = 'No se pudo abrir el comprobante. Intenta de nuevo.';

export type ProofLink = PrivateLink;
export type ProofTab = PrivateTab;
export type OpenProofResult = OpenLinkResult;

export function openPaymentProof(
  path: string,
  request: (path: string) => Promise<ProofLink>,
  openTab?: () => ProofTab | null,
): Promise<OpenProofResult> {
  return openPrivateLink(path, PROOF_ERROR_MESSAGE, request, openTab);
}
