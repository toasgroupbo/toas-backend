// Nest framework
import { Logger } from '@nestjs/common';

// Librerías externas
import * as fs from 'fs';

// Constantes
import { BcpCertificate, certificatePath } from '../certificates.constants';

//! el certificado no se pudo cargar (falta el archivo o la contraseña no coincide)
export class CertificateUnavailableError extends Error {
  constructor(name: BcpCertificate, reason: string) {
    super(`BCP certificate ${name} unavailable: ${reason}`);
    this.name = 'CertificateUnavailableError';
  }
}

//! certificado leído de static/certs que se vuelve a cargar solo cuando el archivo cambia (se sube
//! uno nuevo con POST /multimedia/certificates), sin reiniciar la app. Si falla:
//!  - al arrancar: la app arranca igual y solo falla lo que usa este certificado (antes no arrancaba);
//!  - al recargar: se sigue usando el anterior (p. ej. el nuevo tiene otra contraseña y todavía no se
//!    cambió la variable de entorno). Un archivo que ya falló no se reintenta hasta que vuelva a cambiar
export class ReloadableCertificate<T> {
  private value: T | null = null;
  private loadedMtimeMs: number | null = null;
  private failedMtimeMs: number | null = null;
  private lastError = 'not loaded yet';

  constructor(
    private readonly name: BcpCertificate,
    private readonly load: (file: Buffer) => T,
    private readonly logger: Logger,
  ) {}

  //! el certificado vigente (lanza CertificateUnavailableError si nunca se pudo cargar)
  get(): T {
    this.refresh();
    if (this.value === null) {
      throw new CertificateUnavailableError(this.name, this.lastError);
    }
    return this.value;
  }

  refresh(): void {
    const filePath = certificatePath(this.name);

    let mtimeMs: number;
    try {
      mtimeMs = fs.statSync(filePath).mtimeMs;
    } catch {
      if (this.lastError !== 'file not found') {
        this.lastError = 'file not found';
        this.logger.error(`❌ Falta el certificado ${filePath}`);
      }
      return;
    }

    if (mtimeMs === this.loadedMtimeMs || mtimeMs === this.failedMtimeMs) {
      return;
    }

    try {
      this.value = this.load(fs.readFileSync(filePath));
      const reloaded = this.loadedMtimeMs !== null;
      this.loadedMtimeMs = mtimeMs;
      this.failedMtimeMs = null;
      this.lastError = '';
      if (reloaded) this.logger.log(`🔄 Certificado ${this.name} recargado`);
    } catch (error) {
      this.failedMtimeMs = mtimeMs;
      this.lastError = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `❌ No se pudo cargar el certificado ${this.name}: ${this.lastError}` +
          (this.value === null ? '' : ' (se sigue usando el anterior)'),
      );
    }
  }
}
