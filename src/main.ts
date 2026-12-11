// Nest framework
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';

// Librerías externas
import { randomUUID } from 'crypto';

// Constantes
import { envs } from './config/environments/environments';

// Servicios / helpers
import { AppModule } from './app.module';
import { setupSwagger } from './config/swagger/swagger.config';

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  const logger = new Logger('Bootstrap');

  //! errores de version de node en dockploy (Node < 19 no tiene globalThis.crypto)
  if (!globalThis.crypto) {
    Object.defineProperty(globalThis, 'crypto', { value: { randomUUID } });
  }

  //! cors global enable
  app.enableCors();

  //! IP real del cliente detrás del proxy (la usa el rate limit de login/2fa)
  app.set('trust proxy', envs.TRUST_PROXY_HOPS);

  app.setGlobalPrefix('api');

  //! SWAGGER_ENABLED=false para no publicar /api/docs en producción
  if (envs.SWAGGER_ENABLED) setupSwagger(app);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.listen(envs.PORT);
  logger.log(`🚀 Server is running on: http://localhost:${envs.PORT}/api`);

  //! si llega a producción, cada QR cobra el monto de prueba en lugar del precio real
  if (envs.QR_TEST_AMOUNT > 0) {
    logger.warn(
      `⚠️ QR_TEST_AMOUNT activo: los QR del BCP cobran ${envs.QR_TEST_AMOUNT} Bs en lugar del precio real`,
    );
  }

  //! sin una URL completa, el link del mail de "recuperar contraseña" no abre y los tickets en PDF salen sin QR
  if (!isFullUrl(envs.FRONTEND_URL)) {
    logger.warn(
      `⚠️ FRONTEND_URL no es una URL completa ("${envs.FRONTEND_URL ?? ''}"): el link de recuperar contraseña no va a funcionar y los tickets en PDF salen sin QR`,
    );
  }
}

function isFullUrl(value?: string): boolean {
  try {
    return Boolean(value && new URL(value).host);
  } catch {
    return false;
  }
}
void main();
