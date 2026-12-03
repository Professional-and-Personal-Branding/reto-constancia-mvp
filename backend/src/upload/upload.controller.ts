import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { pipeline, Readable } from 'stream';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { UploadService } from './upload.service';
import { SignUploadDto } from './dto/sign-upload.dto';
import { PHOTO_ROUTE_LIMIT, UploadPurpose } from './upload-policy';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtPayload } from '../auth/auth.service';
import { ChallengesService } from '../challenges/challenges.service';
import { resolveUploadSignLimit } from '../common/http';

@ApiTags('upload')
@Controller('upload')
export class UploadController {
  constructor(
    private readonly upload: UploadService,
    private readonly challenges: ChallengesService,
  ) {}

  /** Regla de participación según el propósito (spec upload-guardrails). */
  private assertCanUpload(challengeId: string, userId: string, purpose: UploadPurpose) {
    return purpose === 'activity'
      ? this.challenges.assertActiveParticipant(challengeId, userId)
      : this.challenges.assertPaymentParticipant(challengeId, userId);
  }

  @Post('sign')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  // Se lee en cada petición: UPLOAD_SIGN_LIMIT (30 por defecto) también desde backend/.env
  @Throttle({ default: { limit: () => resolveUploadSignLimit(process.env), ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Firma una subida de un participante para un reto y un propósito (Cloudinary o simulador local en dev)',
  })
  @ApiResponse({ status: 403, description: 'No participas en este reto' })
  @ApiResponse({ status: 404, description: 'Reto no encontrado' })
  @ApiResponse({ status: 429, description: 'Demasiadas firmas en un minuto' })
  async sign(@Body() dto: SignUploadDto, @CurrentUser() user: JwtPayload) {
    await this.assertCanUpload(dto.challengeId, user.sub, dto.purpose);
    return this.upload.signUpload(dto.challengeId, user.sub, dto.purpose, dto.visibility);
  }

  /** Sin sesión a propósito: el enlace firmado se abre en una pestaña nueva. */
  @Get('local/file')
  @ApiOperation({
    summary:
      'Abre un comprobante del simulador local con un enlace firmado que vence (solo dev; lo entregan las rutas de comprobante)',
  })
  @ApiResponse({ status: 403, description: 'Enlace vencido o no válido' })
  @ApiResponse({ status: 404, description: 'Solo en modo local' })
  async localFile(
    @Query('id') id: unknown,
    @Query('exp') exp: unknown,
    @Query('sig') sig: unknown,
    @Res() res: Response,
  ) {
    const file = await this.upload.readLocalProof(id, exp, sig);
    res.set({
      'Content-Type': file.contentType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
    });
    res.send(file.content);
  }

  /** Sin sesión a propósito: la cargan `<img>` y una pestaña nueva. */
  @Get('photo')
  // Límite propio: el global (100 por minuto) cortaría una cola de validación completa
  @Throttle({ default: { limit: PHOTO_ROUTE_LIMIT, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Sirve una foto privada (miniatura o tamaño de vista) con un enlace firmado que vence (lo entregan las rutas de actividades)',
  })
  @ApiResponse({ status: 403, description: 'Enlace vencido o no válido' })
  @ApiResponse({ status: 404, description: 'Foto no encontrada' })
  @ApiResponse({ status: 502, description: 'No se pudo cargar la foto' })
  async photo(
    @Query('id') id: unknown,
    @Query('variant') variant: unknown,
    @Query('exp') exp: unknown,
    @Query('sig') sig: unknown,
    @Res() res: Response,
  ) {
    const file = await this.upload.readPrivatePhoto(id, variant, exp, sig);
    res.set({
      'Content-Type': file.contentType,
      'Content-Disposition': 'inline',
      'Cache-Control': `private, max-age=${file.maxAge}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
    });
    if (file.content instanceof Readable) {
      // Un corte a mitad de camino cierra la respuesta: ya no hay estado que cambiar
      pipeline(file.content, res, () => undefined);
      return;
    }
    res.send(file.content);
  }

  @Post('local')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Simulador local de Cloudinary (solo dev, requiere sesión): aplica las mismas reglas que la firma y devuelve secure_url/public_id',
  })
  async local(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file?: Express.Multer.File,
    @Body('folder') folder?: string,
    @Body('type') type?: string,
  ) {
    if (!this.upload.isLocalMode) {
      throw new BadRequestException(
        'El upload local solo está disponible cuando Cloudinary no está configurado.',
      );
    }
    if (!file) throw new BadRequestException('Archivo requerido (campo "file")');
    const parsed = this.upload.parseLocalFolder(folder, user.sub);
    await this.assertCanUpload(parsed.challengeId, user.sub, parsed.purpose);
    return this.upload.saveLocal(file, folder as string, parsed.purpose, type);
  }
}
