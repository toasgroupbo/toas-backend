export enum ValidResoursesForAdmins {
  USER = 'USER',
  COMPANY = 'COMPANY',
  CUSTOMER = 'CUSTOMER',

  //! permisos de company
  CASHIER = 'CASHIER',
  OWNER = 'OWNER',
  BUS = 'BUS',
  //! antes 'PLACES': no coincidía con ValidResourses.PLACE y el permiso no servía (403).
  //! CreateRolePermissionDto sigue aceptando 'PLACES' y lo convierte
  PLACE = 'PLACE',
  OFFICE = 'OFFICE',
  ROUTE = 'ROUTE',
  TRAVEL = 'TRAVEL',

  FILE = 'FILE',
  PAYMENTS = 'PAYMENTS',
  DASHBOARD = 'DASHBOARD',
  COMMISSION = 'COMMISSION',
  TRANSACTION = 'TRANSACTION',
}

export enum ValidResourses {
  //! solo el superadmin
  ROL = 'ROL',
  SETTING = 'SETTING', //! términos y políticas (GET /settings es público)
  CERTIFICATE = 'CERTIFICATE', //! certificados del BCP (/multimedia/certificates)

  USER = 'USER',
  COMPANY = 'COMPANY',
  CUSTOMER = 'CUSTOMER',

  BANK_ACCOUNT = 'BANK_ACCOUNT',

  CASHIER = 'CASHIER',
  OWNER = 'OWNER',
  BUS = 'BUS',
  PLACE = 'PLACE',
  OFFICE = 'OFFICE',
  ROUTE = 'ROUTE',
  TRAVEL = 'TRAVEL',
  TICKET = 'TICKET',

  FILE = 'FILE',

  DASHBOARD = 'DASHBOARD',
  COMMISSION = 'COMMISSION',
  TRANSACTION = 'TRANSACTION',
  REPORT = 'REPORT', //! reportes (/reports): Finanzas (super admin) y Ventas por cajero (empresa)

  //! solo el cashier

  BUS_CASHIER = 'BUS_CASHIER',
  TRAVEL_CASHIER = 'TRAVEL_CASHIER',
  TICKET_CASHIER = 'TICKET_CASHIER',
  CUSTOMER_CASHIER = 'CUSTOMER_CASHIER',
  ROUTES_CASHIER = 'ROUTES_CASHIER',

  //! en app
  TICKET_APP = 'TICKET_APP',
  CUSTOMER_APP = 'CUSTOMER_APP',
  TRAVEL_APP = 'TRAVEL_APP',
  ROUTE_APP = 'ROUTE_APP',

  //! ambos
  PAYMENTS = 'PAYMENTS',
}
