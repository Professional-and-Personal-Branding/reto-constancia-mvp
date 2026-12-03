'use client';

import { useState } from 'react';

import { api } from '@/lib/api';
import { openPaymentProof, PROOF_ERROR_MESSAGE, type OpenProofResult, type ProofLink } from '@/lib/payment-proof';

/**
 * Control con aspecto de enlace que abre un comprobante con un enlace temporal. No navega por sí
 * mismo: la API nunca entrega la ubicación del archivo junto con los datos de la pantalla.
 */
export function PaymentProofLink({
  path,
  label,
  className,
}: {
  /** Ruta de la API que emite el enlace */
  path: string;
  label: string;
  className: string;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OpenProofResult | null>(null);

  async function open() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    setResult(await openPaymentProof(path, (p) => api<ProofLink>(p)));
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-baseline gap-x-3">
      <button type="button" onClick={open} aria-busy={busy} className={className}>
        {label}
      </button>
      {result?.status === 'error' && (
        <p role="alert" className="text-bad text-xs">
          {PROOF_ERROR_MESSAGE}
        </p>
      )}
      {result?.status === 'blocked' && (
        <a href={result.url} target="_blank" rel="noopener noreferrer" className={className}>
          Abrir comprobante
        </a>
      )}
    </div>
  );
}
