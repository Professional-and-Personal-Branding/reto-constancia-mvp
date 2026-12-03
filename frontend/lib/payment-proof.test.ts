import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openPaymentProof, PROOF_ERROR_MESSAGE, type ProofTab } from './payment-proof.ts';

const LINK = { url: 'https://api.example.org/link', expiresAt: null };

function fakeTab() {
  const log: string[] = [];
  const tab: ProofTab = {
    opener: 'la ventana de la aplicación',
    location: { replace: (url) => void log.push(`replace ${url}`) },
    close: () => void log.push('close'),
  };
  return { tab, log };
}

test('abre la pestaña en el clic, sin opener, y después carga el enlace emitido', async () => {
  const { tab, log } = fakeTab();
  const order: string[] = [];
  const pending = openPaymentProof(
    '/challenges/c/participants/me/payment-proof',
    async (path) => {
      order.push(`request ${path} opener=${String(tab.opener)}`);
      return LINK;
    },
    () => {
      order.push('open');
      return tab;
    },
  );
  assert.equal(order[0], 'open');
  assert.deepEqual(await pending, { status: 'opened' });
  assert.deepEqual(order, ['open', 'request /challenges/c/participants/me/payment-proof opener=null']);
  assert.deepEqual(log, [`replace ${LINK.url}`]);
});

test('si la API falla cierra la pestaña y avisa en español', async () => {
  const { tab, log } = fakeTab();
  const result = await openPaymentProof(
    '/p',
    async () => {
      throw new Error('404');
    },
    () => tab,
  );
  assert.deepEqual(result, { status: 'error', message: PROOF_ERROR_MESSAGE });
  assert.deepEqual(log, ['close']);
  assert.equal(PROOF_ERROR_MESSAGE, 'No se pudo abrir el comprobante. Intenta de nuevo.');
});

test('con la pestaña bloqueada devuelve el enlace para abrirlo a mano', async () => {
  const result = await openPaymentProof(
    '/p',
    async () => LINK,
    () => null,
  );
  assert.deepEqual(result, { status: 'blocked', url: LINK.url });
});
