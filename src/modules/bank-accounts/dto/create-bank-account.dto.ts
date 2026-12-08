// Nest framework
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Librerías externas
import { IsEnum, IsString, IsOptional, IsNotEmpty } from 'class-validator';

// Tipos (interfaces + enums)
import { BankCode } from '../enums/bank-code.enum';
import {
  DocumentType,
  BranchOfficeId,
  DocumentExtension,
} from '../entities/bank-account.entity';

//! account, titularName y documentNumber no pueden ser "": antes se guardaban vacíos y el pago al
//! dueño fallaba recién al procesarse. Lo usan también companies y owners (create y update)

export class CreateBankAccountDto {
  @ApiProperty({
    enum: BankCode,
    example: BankCode.BANCO_DE_CREDITO,
  })
  @IsEnum(BankCode)
  bankCode: BankCode;

  @ApiProperty({ example: '1234567890' })
  @IsString()
  @IsNotEmpty()
  account: string;

  @ApiProperty({
    example: 'Nombre del titular',
  })
  @IsString()
  @IsNotEmpty()
  titularName: string;

  @ApiProperty({
    enum: BranchOfficeId,
    example: BranchOfficeId.LA_PAZ,
  })
  @IsEnum(BranchOfficeId)
  branchOfficeId: BranchOfficeId;

  @ApiProperty({ example: '1234567890' })
  @IsString()
  @IsNotEmpty()
  documentNumber: string;

  @ApiProperty({
    enum: DocumentType,
    example: DocumentType.CI,
  })
  @IsEnum(DocumentType)
  documentType: DocumentType;

  @ApiPropertyOptional({
    enum: DocumentExtension,
    example: DocumentExtension.CH,
  })
  @IsEnum(DocumentExtension)
  @IsOptional()
  documentExtension?: DocumentExtension;
}
