'use client';

import { useState } from 'react';

import { api } from '@/lib/api';
import { PHOTO_ERROR_MESSAGE, PUBLIC_LABEL } from '@/lib/photo-privacy';
import { openPrivateLink, type OpenLinkResult, type PrivateLink } from '@/lib/private-link';
import type { ActivityPhoto, PhotoType } from '@/lib/types';

const TYPE_LABEL: Record<PhotoType, string> = {
  ACTIVITY: 'Actividad',
  HEART_RATE: 'FC',
  METRICS: 'Métricas',
};

/**
 * Miniatura de la cola de validación. El enlace en tamaño de vista se pide al hacer clic: la
 * pantalla no guarda enlaces que abran la foto original.
 */
export function QueuePhoto({ activityId, photo }: { activityId: string; photo: ActivityPhoto }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OpenLinkResult | null>(null);
  const type = TYPE_LABEL[photo.type];

  async function open() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    setResult(
      await openPrivateLink(`/activities/${activityId}/photos/${photo.id}/link`, PHOTO_ERROR_MESSAGE, (path) =>
        api<PrivateLink>(path),
      ),
    );
    setBusy(false);
  }

  return (
    <div className="flex-1 min-w-0 text-center">
      <button
        type="button"
        onClick={open}
        aria-busy={busy}
        aria-label={`Ver foto: ${type} (${photo.isPrivate ? 'privada' : 'no privada'})`}
        className="block w-full group"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.thumbUrl}
          alt={type}
          className="w-full h-32 object-cover rounded-md border border-line group-hover:border-accent transition"
        />
        <span className="block text-xs text-ink-mute mt-1">{type} · Ver foto</span>
      </button>
      {!photo.isPrivate && <span className="badge bg-warn/15 text-warn mt-1">{PUBLIC_LABEL}</span>}
      {result?.status === 'error' && (
        <p role="alert" className="text-bad text-xs mt-1">
          {result.message}
        </p>
      )}
      {result?.status === 'blocked' && (
        <a
          href={result.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block text-xs text-accent underline mt-1"
        >
          Abrir foto
        </a>
      )}
    </div>
  );
}
