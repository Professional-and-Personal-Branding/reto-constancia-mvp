/*
 * Abrir un archivo privado (comprobante o foto) con el enlace temporal que entrega la API.
 * La pestaña se abre en el mismo clic, sin `opener`, y recién después se pide el enlace.
 */
export interface PrivateLink {
  url: string;
  /** null cuando el enlace no vence (archivos no privados) */
  expiresAt: string | null;
}

/** Lo que se usa de la pestaña nueva. */
export interface PrivateTab {
  opener: unknown;
  location: { replace(url: string): void };
  close(): void;
}

export type OpenLinkResult =
  | { status: 'opened' }
  /** El navegador bloqueó la pestaña: se ofrece el enlace ya emitido */
  | { status: 'blocked'; url: string }
  | { status: 'error'; message: string };

export async function openPrivateLink(
  path: string,
  errorMessage: string,
  request: (path: string) => Promise<PrivateLink>,
  openTab: () => PrivateTab | null = () => window.open('', '_blank'),
): Promise<OpenLinkResult> {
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
    return { status: 'error', message: errorMessage };
  }
}
