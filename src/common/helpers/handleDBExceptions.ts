// Nest framework
import { ConflictException, HttpException } from '@nestjs/common';

//! siempre lanza: `never` le avisa a TypeScript que después del catch no se sigue (antes los create/update
//! figuraban como que podían devolver undefined)
export function handleDBExceptions(error: unknown): never {
  if (error instanceof HttpException) throw error;

  const { code, detail } = (error ?? {}) as { code?: string; detail?: string };
  if (code === '23505') throw new ConflictException(detail); //! email
  if (code === '23503') throw new ConflictException(detail); //! key not exist

  throw error;
}
