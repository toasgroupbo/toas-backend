//! Bolivia no tiene horario de verano: siempre UTC-4. El servidor corre en UTC, así que
//! `setHours(0, 0, 0, 0)` da el día UTC (de 20:00 a 24:00 en Bolivia ya es "mañana")
export const BOLIVIA_OFFSET = '-04:00';
const BOLIVIA_OFFSET_MS = -4 * 60 * 60 * 1000;

//! fecha de hoy en Bolivia como 'YYYY-MM-DD'
export function boliviaToday(): string {
  return new Date(Date.now() + BOLIVIA_OFFSET_MS).toISOString().slice(0, 10);
}

//! inicio y fin de un día de Bolivia ('YYYY-MM-DD'); sin fecha = hoy
export function boliviaDayRange(date: string = boliviaToday()) {
  return {
    start: new Date(`${date}T00:00:00${BOLIVIA_OFFSET}`),
    end: new Date(`${date}T23:59:59.999${BOLIVIA_OFFSET}`),
  };
}
