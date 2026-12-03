import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listCloudinaryAssets } from './cloudinary-assets.mjs';

test('el reporte lista los archivos públicos y autenticados, con su tipo de entrega', async () => {
  const calls = [];
  const asset = (public_id) => ({ public_id, bytes: 10, created_at: '2026-12-01T00:00:00Z' });
  const pages = {
    'upload:': { resources: [asset('base/foto')], next_cursor: 'mas' },
    'upload:mas': { resources: [asset('base/foto-2')] },
    'authenticated:': { resources: [asset('base/comprobante')] },
  };
  const cloudinary = {
    api: {
      resources: async (options) => {
        calls.push(options);
        return pages[`${options.type}:${options.next_cursor ?? ''}`];
      },
    },
  };

  const assets = await listCloudinaryAssets(cloudinary, 'base');

  assert.deepEqual(
    assets.map((a) => [a.id, a.type]),
    [
      ['base/foto', 'upload'],
      ['base/foto-2', 'upload'],
      ['base/comprobante', 'authenticated'],
    ],
  );
  assert.deepEqual(assets[0], {
    id: 'base/foto',
    type: 'upload',
    bytes: 10,
    createdAt: '2026-12-01T00:00:00Z',
  });
  assert.ok(calls.every((c) => c.prefix === 'base/' && c.resource_type === 'image'));
});
