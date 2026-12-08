// Nest framework
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

// Entidades
import { Setting } from './entities/setting.entity';

// Servicios / helpers
import { SettingsService } from './settings.service';
import { SettingsController } from './settings.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Setting])],

  controllers: [SettingsController],
  providers: [SettingsService],

  exports: [TypeOrmModule, SettingsService],
})
export class SettingsModule {}
