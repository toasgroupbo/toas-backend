// Nest framework
import { PartialType } from '@nestjs/swagger';

// DTOs
import { CreateSettingDto } from './create-setting.dto';

export class UpdateSettingDto extends PartialType(CreateSettingDto) {}
