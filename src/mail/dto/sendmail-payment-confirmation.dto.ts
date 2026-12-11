//! datos del ticket en PDF (el del mail de confirmación y el que se descarga desde la app)
export class TicketDocumentDto {
  ticketId: number;
  ticketNumber: string;
  ticketDate: string;
  totalPrice: number;

  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerCi: string;

  companyName: string;
  lane: string;
  saleType: string;
  paymentMethod: string;

  origin: string;
  destination: string;
  departureDate: string;
  departureDay: string;
  departureTime: string;
  arrivalDate: string;
  duration: string;
  terminalAddress: string;
  terminalDestinationAddress: string;

  //! link de la consulta pública que va en el QR. null: el PDF sale sin QR
  verifyUrl: string | null;

  passengers: PassengerDto[];
}

export class SendMailPaymentConfirmationDto extends TicketDocumentDto {
  to: string;
}

class PassengerDto {
  name: string;
  ci: string;
  seat: string;
  deck: string;
  price: number;
}
