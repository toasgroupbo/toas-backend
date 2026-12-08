// Nest framework
import {
  Get,
  Res,
  Post,
  Body,
  Param,
  Delete,
  Controller,
  ParseArrayPipe,
  UploadedFiles,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';

// Librerías externas
import { Response } from 'express';
import { diskStorage } from 'multer';

// Tipos (interfaces + enums)
import { ValidPermissions, ValidResourses } from 'src/common/enums';

// Entidades
import { User } from 'src/modules/users/entities/user.entity';

// Servicios / helpers
import { FilesService } from './files.service';
import { fileFilter } from './helpers/fileFilter.helper';
import { fileNamer } from './helpers/fileNamer.helper';
import { Auth, GetUser, Resource } from 'src/auth/decorators';

//! los certificados del BCP se suben con POST /multimedia/certificates (CertificatesController)

//!
@Resource(ValidResourses.FILE)
//!

@ApiTags('Files')
@Controller('multimedia')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  //? ============================================================================================== */
  //?                                        Upload                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.CREATE)
  @ApiBearerAuth('access-token')
  //!
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
        },
      },
    },
  })
  @UseInterceptors(
    FilesInterceptor('files', 3, {
      limits: { fileSize: 5 * 1024 * 1024 }, // 5MB en bytes
      fileFilter: fileFilter,
      storage: diskStorage({
        destination: './static/uploads',
        filename: fileNamer,
      }),
    }),
  )
  upload(@UploadedFiles() files: Express.Multer.File[]) {
    if (!files || files.length === 0) {
      throw new BadRequestException(
        'Make sure that at least one file was uploaded',
      );
    }
    return this.filesService.getSecureUrl(files);
  }

  //? ============================================================================================== */
  //?                                      GetFiles                                                  */
  //? ============================================================================================== */

  //! público (la app muestra logos y fotos de buses). Sirve solo desde static/uploads: root fijo y
  //! nombre validado en el service
  @Get('/upload/:file')
  getFile(@Res() res: Response, @Param('file') file: string) {
    const fileName = this.filesService.getFile(file);
    res.sendFile(fileName, {
      root: this.filesService.uploadPath,
      dotfiles: 'deny',
    });
  }

  //? ============================================================================================== */
  //?                                   GetAllFiles                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.READ)
  @ApiBearerAuth('access-token')
  //!
  @Get('uploads')
  getAllFiles() {
    return this.filesService.getAllFiles();
  }

  //? ============================================================================================== */
  //?                                  deletedFiles                                                  */
  //? ============================================================================================== */

  //!
  @Auth(ValidPermissions.DELETE)
  @ApiBearerAuth('access-token')
  //!
  @Delete()
  deleteFiles(
    @Body(new ParseArrayPipe({ items: String })) deleteDto: string[],
    @GetUser() user: User,
  ) {
    return this.filesService.deletedFiles(deleteDto, user);
  }
}
