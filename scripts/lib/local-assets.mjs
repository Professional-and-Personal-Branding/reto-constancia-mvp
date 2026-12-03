/**
 * Archivos guardados por el simulador local bajo la carpeta base: los públicos
 * (`uploads/<base>`) y los privados (`uploads/_private/<base>`). El id es el mismo que guarda la
 * base de datos, sin la carpeta `_private` ni la extensión. Solo lee.
 */
import { readdir, stat } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';

const AREAS = [
  { dir: '', type: 'public' },
  { dir: '_private', type: 'private' },
];

export async function listLocalAssets(uploads, base) {
  const out = [];
  for (const { dir, type } of AREAS) {
    const areaRoot = join(uploads, dir);
    await walk(join(areaRoot, ...base.split('/')), async (path) => {
      const info = await stat(path);
      const rel = relative(areaRoot, path).split(sep).join('/');
      out.push({
        id: rel.slice(0, rel.length - extname(rel).length),
        type,
        bytes: info.size,
        createdAt: info.mtime.toISOString(),
      });
    });
  }
  return out;
}

async function walk(dir, visit) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return;
    throw e;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, visit);
    else if (entry.isFile()) await visit(path);
  }
}
