import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { listLocalAssets } from './local-assets.mjs';

test('huérfanos locales: lista los archivos públicos y los privados con el mismo id', async () => {
  const uploads = await mkdtemp(join(tmpdir(), 'reto-uploads-'));
  try {
    for (const [area, name] of [
      ['', 'publica.png'],
      ['_private', 'privada.jpg'],
    ]) {
      const dir = join(uploads, area, 'reto-constancia', 'reto', 'ana', 'activity');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name), 'x');
    }
    const found = await listLocalAssets(uploads, 'reto-constancia');
    assert.deepEqual(
      found.map(({ id, type, bytes }) => ({ id, type, bytes })),
      [
        { id: 'reto-constancia/reto/ana/activity/publica', type: 'public', bytes: 1 },
        { id: 'reto-constancia/reto/ana/activity/privada', type: 'private', bytes: 1 },
      ],
    );
  } finally {
    await rm(uploads, { recursive: true, force: true });
  }
});

test('huérfanos locales: sin carpeta de subidas no hay nada que listar', async () => {
  assert.deepEqual(await listLocalAssets(join(tmpdir(), 'reto-no-existe'), 'reto-constancia'), []);
});
