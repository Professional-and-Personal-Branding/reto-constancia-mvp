import { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { join } from 'path';

import { isPrivateUploadPath } from './upload-policy';

/**
 * Archivos subidos en modo local (simulador de Cloudinary; en producción se usa Cloudinary).
 * Las fotos de actividad se sirven de forma estática; los comprobantes responden 404 y solo se
 * abren con el enlace firmado (spec upload-guardrails).
 */
export function applyLocalUploads(app: NestExpressApplication): void {
  app.use('/uploads', (req: Request, res: Response, next: NextFunction) => {
    if (isPrivateUploadPath(req.path)) {
      res.status(404).json({ statusCode: 404, message: 'Not Found' });
      return;
    }
    next();
  });
  app.useStaticAssets(join(process.cwd(), 'uploads'), { prefix: '/uploads' });
}
