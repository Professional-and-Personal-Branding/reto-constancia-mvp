import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openPrivateLink, type PrivateTab } from './private-link.ts';

const MESSAGE = 'No se pudo abrir la foto. Intenta de nuevo.';

test('foto privada: abre la pestaña sin opener antes de pedir el enlace y avisa si falla', async () => {
  const log: string[] = [];
  const tab: PrivateTab = {
    opener: 'la aplicación',
    location: { replace: (url) => void log.push(`replace ${url}`) },
    close: () => void log.push('close'),
  };
  const opened = await openPrivateLink(
    '/activities/a/photos/p/link',
    MESSAGE,
    async (path) => {
      log.push(`request ${path} opener=${String(tab.opener)}`);
      return { url: 'https://api.example.org/foto', expiresAt: null };
    },
    () => {
      log.push('open');
      return tab;
    },
  );
  assert.deepEqual(opened, { status: 'opened' });
  assert.deepEqual(log, [
    'open',
    'request /activities/a/photos/p/link opener=null',
    'replace https://api.example.org/foto',
  ]);

  const failed = await openPrivateLink(
    '/p',
    MESSAGE,
    async () => {
      throw new Error('403');
    },
    () => tab,
  );
  assert.deepEqual(failed, { status: 'error', message: MESSAGE });
  assert.equal(log.at(-1), 'close');
});
