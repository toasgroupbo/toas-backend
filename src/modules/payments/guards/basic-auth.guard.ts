// Nest framework
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';

// Librerías externas
import { Request, Response } from 'express';

// Constantes
import { envs } from 'src/config/environments/environments';

//! protege el callback del BCP. Si falla responde 200 con State '003': es el formato que espera el banco
@Injectable()
export class BasicAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Basic ')) {
      this.reject(response);
      return false;
    }

    const base64Credentials = authHeader.split(' ')[1];
    const credentials = Buffer.from(base64Credentials, 'base64').toString(
      'ascii',
    );
    const [username, password] = credentials.split(':');

    if (username !== envs.BCP_USER || password !== envs.BCP_PUBLIC_TOKEN) {
      this.reject(response);
      return false;
    }

    return true;
  }

  private reject(response: Response) {
    response.status(200).json({
      State: '003',
      Mensaje: 'Credenciales incorrectas',
      Data: {
        id: `E-${Date.now()}`,
      },
    });
  }
}
