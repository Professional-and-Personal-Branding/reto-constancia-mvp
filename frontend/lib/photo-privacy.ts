/*
 * Textos de la privacidad de una foto (spec activity-photo-access).
 */
import type { PhotoType } from './types.ts';

export const PRIVACY_LEGEND = 'Privacidad de la foto';
export const PRIVATE_LABEL = 'Privada (recomendado)';
export const PRIVATE_HELP = 'Solo tú y los administradores pueden verla, con enlaces que vencen en minutos.';
export const PUBLIC_LABEL = 'No privada';
export const PUBLIC_WARNING =
  'Cualquier persona que tenga el enlace de esta foto podrá abrirla, sin iniciar sesión y sin vencimiento. En la plataforma solo la verán tú y los administradores.';
export const HEALTH_WARNING = 'Esta captura puede mostrar datos de salud (frecuencia cardíaca, ritmo o ubicación).';
export const STORED_PRIVACY_HINT = 'Para cambiarla, quítala y vuelve a subirla.';
export const PHOTO_ERROR_MESSAGE = 'No se pudo abrir la foto. Intenta de nuevo.';

/** Advertencia de una foto no privada; en la captura de FC avisa primero de los datos de salud. */
export function publicPhotoWarning(type: PhotoType): string {
  return type === 'HEART_RATE' ? `${HEALTH_WARNING} ${PUBLIC_WARNING}` : PUBLIC_WARNING;
}

/** Privacidad de una foto ya guardada, que no se puede cambiar. */
export function storedPrivacyLabel(isPrivate: boolean): 'Privada' | 'No privada' {
  return isPrivate ? 'Privada' : 'No privada';
}
