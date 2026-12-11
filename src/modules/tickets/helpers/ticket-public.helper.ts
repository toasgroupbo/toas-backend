// Constantes
import { envs } from 'src/config/environments/environments';

//! horas que sigue disponible la consulta pública del QR después de cerrado el viaje (o anulado el ticket)
export const PUBLIC_TICKET_HOURS_AFTER_CLOSE = 24;

//! número que se muestra en el PDF, el mail y la consulta pública (TK-000123)
export function formatTicketNumber(ticketId: number): string {
  return `TK-${ticketId.toString().padStart(6, '0')}`;
}

//! link de la consulta pública que va en el QR: página del front (panel web) en FRONTEND_URL.
//! null si FRONTEND_URL no es una URL completa (el PDF sale sin QR)
export function buildTicketVerifyUrl(publicToken: string): string | null {
  const base = envs.FRONTEND_URL?.trim().replace(/\/+$/, '');

  try {
    if (!base || !new URL(base).host) return null;
  } catch {
    return null;
  }

  return `${base}/ticket/${publicToken}`;
}

//! CI a medias para la consulta pública (la ve cualquiera que tenga el QR): solo los últimos 3
export function maskCi(ci?: string | null): string | null {
  if (!ci) return null;
  return ci.length <= 3 ? '****' : `****${ci.slice(-3)}`;
}
