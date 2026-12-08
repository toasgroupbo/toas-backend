// Nest framework
import { Injectable, Logger, NotFoundException } from '@nestjs/common';

// Librerías externas
import * as path from 'path';
import { existsSync, promises as fs } from 'fs';
import { DataSource, Like, Not } from 'typeorm';

// Constantes
import { UPLOADED_FILE_NAME } from './helpers/fileNamer.helper';

// Entidades
import { Bus } from 'src/modules/buses/entities/bus.entity';
import { User } from 'src/modules/users/entities/user.entity';
import { Company } from 'src/modules/companies/entities/company.entity';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  readonly uploadPath = path.resolve('./static/uploads/');

  constructor(private readonly dataSource: DataSource) {}

  //? ---------------------------------------------------------------------------------------------- */
  //?                                        Upload                                                  */
  //? ---------------------------------------------------------------------------------------------- */

  getSecureUrl(files: Express.Multer.File[]): string[] {
    return files.map((file) => `/api/multimedia/upload/${file.filename}`);
  }

  //? ---------------------------------------------------------------------------------------------- */
  //?                                      GetFile                                                   */
  //? ---------------------------------------------------------------------------------------------- */

  //! solo nombres generados por fileNamer: antes ".." codificado como %2F (..%2Fcerts%2FTOASL.pfx)
  //! salía de static/uploads y permitía descargar los certificados del BCP sin login
  getFile(fileName: string): string {
    if (
      !UPLOADED_FILE_NAME.test(fileName) ||
      !existsSync(path.join(this.uploadPath, fileName))
    ) {
      throw new NotFoundException('File not found');
    }
    return fileName;
  }

  //? ---------------------------------------------------------------------------------------------- */
  //?                                 deletedFiles                                                   */
  //? ---------------------------------------------------------------------------------------------- */

  //! un admin de empresa no puede borrar una imagen que use otra empresa (logo o fotos de bus): las
  //! URLs son públicas. Esos archivos (y los que no existen) se saltean, igual que antes
  async deletedFiles(multimediaFiles: string[] | undefined, actor: User) {
    if (!multimediaFiles || multimediaFiles.length === 0) return;

    for (const multimediaFile of multimediaFiles) {
      const fileName = multimediaFile.split('/').pop();
      if (!fileName || !UPLOADED_FILE_NAME.test(fileName)) continue;

      if (
        actor.company &&
        (await this.isUsedByOtherCompany(fileName, actor.company.id))
      ) {
        this.logger.warn(
          `El user ${actor.id} intentó borrar ${fileName}, que usa otra empresa`,
        );
        continue;
      }

      try {
        await fs.unlink(path.join(this.uploadPath, fileName));
      } catch {
        //! Si no existe o falla, simplemente se ignora
      }
    }
  }

  //? ---------------------------------------------------------------------------------------------- */
  //?                                  GetAllFiles                                                   */
  //? ---------------------------------------------------------------------------------------------- */

  async getAllFiles(): Promise<string[]> {
    try {
      const files = await fs.readdir(this.uploadPath);
      return files.filter((file) => !file.startsWith('.')); //! sin .gitkeep
    } catch (error) {
      this.logger.error('No se pudo leer la carpeta de uploads', error);
      throw new Error('No se pudo leer la carpeta de uploads');
    }
  }

  //? ---------------------------------------------------------------------------------------------- */
  //?                                        Helpers                                                 */
  //? ---------------------------------------------------------------------------------------------- */

  private async isUsedByOtherCompany(
    fileName: string,
    companyId: number,
  ): Promise<boolean> {
    //! la columna guarda la URL (/api/multimedia/upload/<archivo>); el uuid hace único el nombre
    const url = Like(`%${fileName}`);
    const otherCompany = { id: Not(companyId) };

    const [inBus, inLogo] = await Promise.all([
      this.dataSource.manager.exists(Bus, {
        where: [
          { interior_image: url, company: otherCompany },
          { exterior_image: url, company: otherCompany },
        ],
      }),
      this.dataSource.manager.exists(Company, {
        where: { logo: url, ...otherCompany },
      }),
    ]);

    return inBus || inLogo;
  }
}
