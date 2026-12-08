// Nest framework
import { BadRequestException } from '@nestjs/common';

export const VALID_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

//! antes un archivo que no era imagen se descartaba en silencio y la respuesta decía "Make sure that
//! at least one file was uploaded" aunque sí se había subido uno
export const fileFilter = (
  req: Express.Request,
  file: Express.Multer.File,
  callback: (error: Error | null, acceptFile: boolean) => void,
) => {
  if (!file) return callback(new Error('file is empty'), false);

  const fileExtension = file.mimetype.split('/')[1]; // se consigue la extencion del archivo

  if (VALID_IMAGE_EXTENSIONS.includes(fileExtension)) {
    return callback(null, true);
  }

  callback(
    new BadRequestException(
      `Only ${VALID_IMAGE_EXTENSIONS.join(', ')} images are allowed`,
    ),
    false,
  );
};
