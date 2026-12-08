// Librerías externas
import { v4 as uuid } from 'uuid';

// Constantes
import { VALID_IMAGE_EXTENSIONS } from './fileFilter.helper';

//! los nombres que genera fileNamer (uuid + extensión). getFile y deletedFiles solo aceptan este
//! formato: así nunca se sirve ni se borra nada fuera de static/uploads
export const UPLOADED_FILE_NAME = new RegExp(
  `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(${VALID_IMAGE_EXTENSIONS.join('|')})$`,
  'i',
);

export const fileNamer = (
  req: Express.Request,
  file: Express.Multer.File,
  callback: (error: Error | null, filename: string) => void,
) => {
  if (!file) return callback(new Error('file is empty'), '');

  const fileExtension = file.mimetype.split('/')[1].toLowerCase();

  callback(null, uuid() + '.' + fileExtension);
};
