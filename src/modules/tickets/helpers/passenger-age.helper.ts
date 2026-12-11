//! edad mínima para viajar sin un adulto en el mismo ticket (app)
export const ADULT_AGE = 18;

//! fecha calendario (YYYY-MM-DD) de un instante en Bolivia: el día de "hoy" o de la salida del
//! viaje no puede salir de la hora UTC del servidor
export function toLaPazDate(date: Date): string {
  return new Date(date).toLocaleDateString('en-CA', {
    timeZone: 'America/La_Paz',
  });
}

//! true si birthDate (YYYY-MM-DD) es posterior a hoy en Bolivia
export function isFutureBirthDate(
  birthDate: string,
  now = new Date(),
): boolean {
  return birthDate > toLaPazDate(now);
}

//! años cumplidos a una fecha (las dos en YYYY-MM-DD). Se comparan los textos "MM-DD": quien
//! nació un 29 de febrero cumple el 1 de marzo en los años no bisiestos
export function ageAt(birthDate: string, onDate: string): number {
  const years = Number(onDate.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return onDate.slice(5) < birthDate.slice(5) ? years - 1 : years;
}
