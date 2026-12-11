//! fotos de datos que el ticket necesita mostrar tal como estaban al momento de la venta.
//! las relaciones en vivo (billing, travel.route, travel.company) pueden cambiar después

//! pasajero de un asiento (travel_seats.passenger y la copia en ticket.seats).
//! birthDate (YYYY-MM-DD) es null en pasajeros viejos y en los que copia la venta en oficina desde la facturación
export interface SeatPassenger {
  name: string;
  ci: string;
  birthDate?: string | null;
}

export interface TicketBillingSnapshot {
  nombre: string;
  ci: string;
}

export interface TicketOfficeSnapshot {
  officeName: string | null;
  address: string | null;
  placeName: string | null;
}

export interface TicketTravelSnapshot {
  companyName: string | null;
  origin: TicketOfficeSnapshot;
  destination: TicketOfficeSnapshot;
}
