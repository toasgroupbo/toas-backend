import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsString,
  IsNotEmpty,
  ArrayUnique,
  ValidateNested,
} from 'class-validator';

import { CreateRolePermissionDto } from './create-role_permissions.dto';

export class CreateRoleDto {
  @ApiProperty({
    example: 'Admin',
  })
  @IsString()
  @IsNotEmpty()
  name: string;

  //! un recurso por rol (unique rol + resourse en la BD): antes un repetido daba un 409 de la base
  @ApiProperty({
    type: [CreateRolePermissionDto],
    example: [
      {
        resourse: 'ROL',
        permissions: ['CREATE', 'READ'],
      },
    ],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateRolePermissionDto)
  @ArrayUnique((permission: CreateRolePermissionDto) => permission.resourse, {
    message: 'Each resource can appear only once',
  })
  permissions: CreateRolePermissionDto[];
}
