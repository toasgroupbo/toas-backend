//! lo que varía por QR; el resto del body (moneda, ciudad, uso único, etc.) es fijo en HttpService
export interface QrGenerate {
  IdCorrelation: string;
  amount: number;
  gloss?: string;
  expiration?: string; // Formato: dia/hora:minutos (ej: 01/02:00)
  collectors?: CollectorInterface[];
}

export interface CollectorInterface {
  name: string;
  parameter: string;
  value: string;
}
