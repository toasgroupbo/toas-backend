// Nest framework
import { BadRequestException } from '@nestjs/common';

// Librerías externas
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

// DTOs
import { CreateBankAccountDto } from '../dto/create-bank-account.dto';

//! para crear una cuenta desde un DTO de edición (todos los campos opcionales): si la empresa o el
//! dueño todavía no tienen cuenta, tiene que venir completa. Responde 400 con los campos que faltan
export async function assertCompleteBankAccount(
  bankAccount: object,
  ownerLabel: 'company' | 'owner',
): Promise<void> {
  const errors = await validate(
    plainToInstance(CreateBankAccountDto, bankAccount),
  );

  if (errors.length) {
    const missing = errors.map((e) => e.property).join(', ');
    throw new BadRequestException(
      `The ${ownerLabel} has no bank account yet: send all its fields (${missing})`,
    );
  }
}
