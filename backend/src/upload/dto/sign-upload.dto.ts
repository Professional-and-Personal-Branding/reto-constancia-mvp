import { IsIn, IsUUID, ValidateIf } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  PHOTO_VISIBILITIES,
  PhotoVisibility,
  UPLOAD_PURPOSES,
  UploadPurpose,
} from '../upload-policy';

/** La carpeta y el tipo de recurso los decide el servidor (spec upload-guardrails). */
export class SignUploadDto {
  @ApiProperty({ description: 'Reto al que pertenece la subida', format: 'uuid' })
  @IsUUID()
  challengeId!: string;

  @ApiProperty({ enum: UPLOAD_PURPOSES, description: 'Foto de actividad o comprobante de pago' })
  @IsIn(UPLOAD_PURPOSES)
  purpose!: UploadPurpose;

  @ApiPropertyOptional({
    enum: PHOTO_VISIBILITIES,
    default: 'private',
    description: 'Privacidad del archivo; `public` solo para fotos de actividad',
  })
  // Solo se omite cuando no viene: un null también es un valor no válido
  @ValidateIf((dto: SignUploadDto) => dto.visibility !== undefined)
  @IsIn(PHOTO_VISIBILITIES)
  visibility?: PhotoVisibility;
}
