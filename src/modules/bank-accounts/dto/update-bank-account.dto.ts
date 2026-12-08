// Nest framework
import { PartialType } from '@nestjs/swagger';

// DTOs
import { CreateBankAccountDto } from './create-bank-account.dto';

export class UpdateBankAccountDto extends PartialType(CreateBankAccountDto) {}
