// Librerías externas
import 'dotenv/config';
import * as joi from 'joi';

interface IEnvironmentVariables {
  // Server
  PORT: number;
  HOST: string;
  TRUST_PROXY_HOPS: number;
  SWAGGER_ENABLED: boolean;

  // JWT
  JWT_SECRET: string;
  SIGN_OPTIONS: string;

  // DB
  DB_HOST: string;
  DB_PORT: number;
  DB_NAME_DATABASE: string;
  DB_USERNAME: string;
  DB_PASSWORD: string;

  //GOOGLE
  GOOGLE_ID_OAUTH: string;
  GOOGLE_SECRET_KEY: string;
  GOOGLE_CALLBACK: string;

  //Mail
  MAIL_HOST: string;
  MAIL_PORT: number;
  MAIL_USER: string;
  MAIL_PASS: string;
  MAIL_FROM: string;

  //Frontend
  FRONTEND_URL: string;

  //BCP
  BCP_USER: string;
  BCP_PASSWORD: string;
  BCP_BUSINESS_CODE: string;
  BCP_PUBLIC_TOKEN: string;
  BCP_APP_USER_ID: string;
  BCP_URL: string;
  BCP_PASSPHRASE: string;
  BCP_SERVER_NAME: string;

  H2H_COMPANYID: string;
  H2H_USERNAME: string;
  H2H_PASSWORD: string;
  H2H_PASSWORD_PAYLOAD: string;
  H2H_PASSWORD_PAYLOAD_AUTH: string;
  H2H_BASEURL: string;
  H2H_PFX_PASSWORD: string;

  H2H_SOURCE_ACCOUNT: string;
  H2H_VOUCHER_EMAIL: string;
  H2H_PROCESS_DOC_NUMBER: string;
  H2H_DOC_TYPE: string;
  H2H_PROCESS_DOC_EXTENSION: string;
  H2H_SIGNER_DOC_NUMBER: string;
  H2H_AUTH_DOC_EXTENSION: string;
  H2H_APPROVER_IDC: string;
  H2H_USER_IP: string;

  //constants
  RESERVATION_EXPIRE_MINUTES: number;
  RESERVATION_QR_EXPIRE_MINUTES: number;
  QR_TEST_AMOUNT: number;
}

//! texto opcional: puede faltar o venir vacío (Google, mail, BCP y H2H no están en todos los entornos;
//! el .env local no tiene las H2H_*)
const optionalString = () => joi.string().allow('');

//! número con valor por defecto: vacío ("") cuenta como "no está"
const numberWithDefault = (value: number) =>
  joi.number().empty('').default(value);

//! antes solo se validaban PORT y RESERVATION_QR_EXPIRE_MINUTES: si faltaba JWT_SECRET la app arrancaba
//! y fallaba cada login y sin SIGN_OPTIONS los tokens no vencían. Ahora la app no arranca si falta
//! algo imprescindible. La vigencia del saldo (antes BALANCE_EXPIRATION_DAYS) está en Settings
const environmentsSchema = joi
  .object<IEnvironmentVariables>({
    // Server
    PORT: numberWithDefault(3000).integer().min(1),
    HOST: optionalString(),
    TRUST_PROXY_HOPS: numberWithDefault(1).integer().min(0),
    //! false para no publicar /api/docs (la lista de todos los endpoints)
    SWAGGER_ENABLED: joi.boolean().empty('').default(true),

    // JWT
    JWT_SECRET: joi.string().required(),
    //! duración del token (formato de jsonwebtoken: '1d', '12h'...)
    SIGN_OPTIONS: joi.string().empty('').default('1d'),

    // DB
    DB_HOST: joi.string().required(),
    DB_PORT: joi.number().integer().min(1).required(),
    DB_NAME_DATABASE: joi.string().required(),
    DB_USERNAME: joi.string().required(),
    DB_PASSWORD: joi.string().required(),

    //GOOGLE
    GOOGLE_ID_OAUTH: optionalString(),
    GOOGLE_SECRET_KEY: optionalString(),
    GOOGLE_CALLBACK: optionalString(),

    //Mail
    MAIL_HOST: optionalString(),
    MAIL_PORT: joi.number().integer().min(1).empty(''),
    MAIL_USER: optionalString(),
    MAIL_PASS: optionalString(),
    MAIL_FROM: optionalString(),

    //Frontend
    //! arma el link de "recuperar contraseña" y el del QR de los tickets (FRONTEND_URL/ticket/:token).
    //! No bloquea el arranque: si no es una URL completa,
    //! main.ts lo avisa en el log
    FRONTEND_URL: optionalString(),

    //BCP
    BCP_USER: optionalString(),
    BCP_PASSWORD: optionalString(),
    BCP_BUSINESS_CODE: optionalString(),
    BCP_PUBLIC_TOKEN: optionalString(),
    BCP_APP_USER_ID: optionalString(),
    BCP_URL: optionalString(),
    BCP_PASSPHRASE: optionalString(),
    BCP_SERVER_NAME: optionalString(),

    H2H_COMPANYID: optionalString(),
    H2H_USERNAME: optionalString(),
    H2H_PASSWORD: optionalString(),
    H2H_PASSWORD_PAYLOAD: optionalString(),
    H2H_PASSWORD_PAYLOAD_AUTH: optionalString(),
    H2H_BASEURL: optionalString(),
    H2H_PFX_PASSWORD: optionalString(),

    H2H_SOURCE_ACCOUNT: optionalString(),
    H2H_VOUCHER_EMAIL: optionalString(),
    H2H_PROCESS_DOC_NUMBER: optionalString(),
    H2H_DOC_TYPE: optionalString(),
    H2H_PROCESS_DOC_EXTENSION: optionalString(),
    H2H_SIGNER_DOC_NUMBER: optionalString(),
    H2H_AUTH_DOC_EXTENSION: optionalString(),
    H2H_APPROVER_IDC: optionalString(),
    H2H_USER_IP: optionalString(),

    //constants
    RESERVATION_EXPIRE_MINUTES: numberWithDefault(10).integer().min(1),
    //! el QR del BCP vence 2 minutos antes que la reserva y su expiración se manda como "00/00:<min>"
    //! (PaymentsService.formatExpirationForBcp): fuera de 3..61 ese formato se rompe
    RESERVATION_QR_EXPIRE_MINUTES: joi
      .number()
      .integer()
      .min(3)
      .max(61)
      .required(),
    //! monto fijo que se cobra en el QR del BCP para pruebas (0 o vacío = monto real)
    QR_TEST_AMOUNT: numberWithDefault(0).min(0),
  })
  .unknown(true);

const validation = environmentsSchema.validate(process.env, {
  abortEarly: false, //! lista todas las variables con problemas, no solo la primera
});

if (validation.error) {
  throw new Error(
    `Environment variables validation error: ${validation.error.message}`,
  );
}

const envVariables: IEnvironmentVariables = validation.value;

export const envs = {
  // Server
  PORT: envVariables.PORT,
  HOST: envVariables.HOST,
  //! proxies delante de la app (Traefik de Dokploy = 1), para que req.ip sea la IP real del cliente
  TRUST_PROXY_HOPS: envVariables.TRUST_PROXY_HOPS,
  SWAGGER_ENABLED: envVariables.SWAGGER_ENABLED,

  // JWT
  JWT_SECRET: envVariables.JWT_SECRET,
  SIGN_OPTIONS: envVariables.SIGN_OPTIONS,

  // DB
  DB_HOST: envVariables.DB_HOST,
  DB_PORT: envVariables.DB_PORT,
  DB_NAME_DATABASE: envVariables.DB_NAME_DATABASE,
  DB_USERNAME: envVariables.DB_USERNAME,
  DB_PASSWORD: envVariables.DB_PASSWORD,

  //GOOGLE
  GOOGLE_ID_OAUTH: envVariables.GOOGLE_ID_OAUTH,
  GOOGLE_SECRET_KEY: envVariables.GOOGLE_SECRET_KEY,
  GOOGLE_CALLBACK: envVariables.GOOGLE_CALLBACK,

  //Mail
  MAIL_HOST: envVariables.MAIL_HOST,
  MAIL_PORT: envVariables.MAIL_PORT,
  MAIL_USER: envVariables.MAIL_USER,
  MAIL_PASS: envVariables.MAIL_PASS,
  MAIL_FROM: envVariables.MAIL_FROM,

  //Frontend
  FRONTEND_URL: envVariables.FRONTEND_URL,

  //BCP
  BCP_USER: envVariables.BCP_USER,
  BCP_PASSWORD: envVariables.BCP_PASSWORD,
  BCP_BUSINESS_CODE: envVariables.BCP_BUSINESS_CODE,
  BCP_PUBLIC_TOKEN: envVariables.BCP_PUBLIC_TOKEN,
  BCP_APP_USER_ID: envVariables.BCP_APP_USER_ID,
  BCP_URL: envVariables.BCP_URL,
  BCP_PASSPHRASE: envVariables.BCP_PASSPHRASE,
  BCP_SERVER_NAME: envVariables.BCP_SERVER_NAME,

  H2H_COMPANYID: envVariables.H2H_COMPANYID,
  H2H_USERNAME: envVariables.H2H_USERNAME,
  H2H_PASSWORD: envVariables.H2H_PASSWORD,
  H2H_PASSWORD_PAYLOAD: envVariables.H2H_PASSWORD_PAYLOAD,
  H2H_PASSWORD_PAYLOAD_AUTH: envVariables.H2H_PASSWORD_PAYLOAD_AUTH,
  H2H_BASEURL: envVariables.H2H_BASEURL,
  H2H_PFX_PASSWORD: envVariables.H2H_PFX_PASSWORD,
  H2H_SOURCE_ACCOUNT: envVariables.H2H_SOURCE_ACCOUNT,
  H2H_VOUCHER_EMAIL: envVariables.H2H_VOUCHER_EMAIL,
  H2H_PROCESS_DOC_NUMBER: envVariables.H2H_PROCESS_DOC_NUMBER,
  H2H_DOC_TYPE: envVariables.H2H_DOC_TYPE,
  H2H_PROCESS_DOC_EXTENSION: envVariables.H2H_PROCESS_DOC_EXTENSION,
  H2H_SIGNER_DOC_NUMBER: envVariables.H2H_SIGNER_DOC_NUMBER,
  H2H_AUTH_DOC_EXTENSION: envVariables.H2H_AUTH_DOC_EXTENSION,
  H2H_APPROVER_IDC: envVariables.H2H_APPROVER_IDC,
  H2H_USER_IP: envVariables.H2H_USER_IP,

  //constants
  RESERVATION_EXPIRE_MINUTES: envVariables.RESERVATION_EXPIRE_MINUTES,
  RESERVATION_QR_EXPIRE_MINUTES: envVariables.RESERVATION_QR_EXPIRE_MINUTES,
  //! monto fijo que se cobra en el QR del BCP para pruebas (0 o vacío = monto real)
  QR_TEST_AMOUNT: envVariables.QR_TEST_AMOUNT,
};
