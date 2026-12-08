//! montos en centavos para sumar sin errores de punto flotante (Postgres devuelve los decimal
//! como texto). Mismo criterio que wallet.service
export const toCents = (value: string | number | null | undefined): number =>
  Math.round(Number(value ?? 0) * 100);

export const fromCents = (cents: number): string => (cents / 100).toFixed(2);
