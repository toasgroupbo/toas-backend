import { PartialType, OmitType, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ValidateNested, IsOptional, IsString } from 'class-validator';

import { CreateOwnerDto } from './create-owner.dto';
import { UpdateBankAccountDto } from 'src/modules/bank-accounts/dto/update-bank-account.dto';

export class UpdateOwnerDto extends PartialType(
  OmitType(CreateOwnerDto, ['bankAccount', 'password'] as const),
) {
  @ApiPropertyOptional({
    type: () => UpdateBankAccountDto,
    description:
      'bank account of the owner. Changing it requires 2FA enabled and currentPassword',
  })
  @ValidateNested()
  @Type(() => UpdateBankAccountDto)
  @IsOptional()
  bankAccount?: UpdateBankAccountDto;

  //! contraseña de quien edita: obligatoria solo si viene bankAccount (la valida el service)
  @ApiPropertyOptional({
    description:
      'Password of the logged-in user. Required when bankAccount is sent',
    example: '123456',
  })
  @IsOptional()
  @IsString()
  currentPassword?: string;
}
