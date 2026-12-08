import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsEnum } from 'class-validator';

import {
  ValidPermissions,
  ValidResoursesForAdmins,
} from '../../../common/enums';

export class CreateRolePermissionDto {
  //! 'PLACES' (valor viejo del enum) se convierte a 'PLACE' para no romper al front
  @ApiProperty({
    description: 'resourse',
    enum: ValidResoursesForAdmins,
    example: ValidResoursesForAdmins.COMPANY,
  })
  @Transform(({ value }: { value: unknown }) =>
    value === 'PLACES' ? ValidResoursesForAdmins.PLACE : value,
  )
  @IsEnum(ValidResoursesForAdmins)
  resourse: ValidResoursesForAdmins;

  @ApiProperty({
    description: 'permissions',
    enum: ValidPermissions,
    isArray: true,
    example: [ValidPermissions.CREATE, ValidPermissions.READ],
  })
  @IsArray()
  @ArrayUnique()
  @IsEnum(ValidPermissions, { each: true })
  permissions: ValidPermissions[];
}
