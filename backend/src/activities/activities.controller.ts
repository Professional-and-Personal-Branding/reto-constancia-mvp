import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

import { ActivitiesService } from './activities.service';
import { CreateActivityDto } from './dto/create-activity.dto';
import { QueryActivitiesDto } from './dto/query-activities.dto';
import { QueryPendingDto } from './dto/query-pending.dto';
import { MyCalendarQueryDto } from './dto/my-calendar-query.dto';
import { RejectActivityDto } from './dto/reject-activity.dto';
import { ResubmitActivityDto } from './dto/resubmit-activity.dto';
import { ValidateActivityDto } from './dto/validate-activity.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtPayload } from '../auth/auth.service';

@ApiTags('activities')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Post()
  @ApiOperation({ summary: 'Registrar actividad del día (participante)' })
  @ApiResponse({ status: 400, description: 'El reto no está activo, o datos inválidos' })
  @ApiResponse({ status: 409, description: 'El reto se está cerrando; vuelve a intentarlo en unos segundos' })
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateActivityDto) {
    return this.activities.create(user.sub, dto);
  }

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Listar actividades con filtros (admin)' })
  findAll(@Query() filter: QueryActivitiesDto) {
    return this.activities.findAll(filter);
  }

  @Get('me')
  @ApiOperation({ summary: 'Mis actividades' })
  findMine(
    @CurrentUser() user: JwtPayload,
    @Query('challengeId') challengeId?: string,
  ) {
    return this.activities.findMine(user.sub, challengeId);
  }

  @Get('me/calendar')
  @ApiOperation({ summary: 'Mi calendario del reto (solo propio)' })
  @ApiResponse({ status: 400, description: 'challengeId requerido y UUID' })
  @ApiResponse({ status: 403, description: 'No participas en este reto' })
  @ApiResponse({ status: 404, description: 'Reto no encontrado' })
  myCalendar(@CurrentUser() user: JwtPayload, @Query() query: MyCalendarQueryDto) {
    return this.activities.myCalendar(user.sub, query.challengeId);
  }

  @Get('pending')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Actividades pendientes de validación' })
  @ApiResponse({ status: 400, description: 'challengeId no es un UUID u order no es asc/desc' })
  findPending(@Query() query: QueryPendingDto) {
    return this.activities.findPending(query);
  }

  @Get('pending/count')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Cuántas actividades pendientes hay en retos activos (admin)' })
  countPending() {
    return this.activities.countPending();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalle de una actividad (su dueño o un admin)' })
  @ApiResponse({ status: 403, description: 'No puedes ver esta actividad' })
  @ApiResponse({ status: 404, description: 'Actividad no encontrada' })
  findOne(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    return this.activities.findOneForViewer(id, user.sub, user.role);
  }

  @Get(':id/photos/:photoId/link')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Enlace para ver una foto en tamaño de vista (dueño o admin)' })
  @ApiResponse({ status: 403, description: 'No puedes ver esta actividad' })
  @ApiResponse({ status: 404, description: 'Actividad no encontrada | Foto no encontrada' })
  photoLink(
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.activities.photoLink(id, photoId, user.sub, user.role);
  }

  @Post(':id/validate')
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Validar actividad (admin). Si no cumple la regla de FC del reto requiere { override: true, note }',
  })
  @ApiResponse({ status: 400, description: 'El reto está cerrado; sus actividades son definitivas' })
  @ApiResponse({
    status: 409,
    description:
      'El reto se está cerrando; vuelve a intentarlo en unos segundos | La actividad se está modificando; vuelve a intentarlo en unos segundos',
  })
  validate(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: ValidateActivityDto,
  ) {
    return this.activities.validate(id, user.sub, dto ?? {});
  }

  @Post(':id/reject')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Rechazar actividad pendiente (admin)' })
  @ApiResponse({ status: 400, description: 'El reto está cerrado; sus actividades son definitivas' })
  @ApiResponse({
    status: 409,
    description:
      'El reto se está cerrando; vuelve a intentarlo en unos segundos | La actividad se está modificando; vuelve a intentarlo en unos segundos | Solo se pueden rechazar actividades pendientes',
  })
  reject(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: RejectActivityDto,
  ) {
    return this.activities.reject(id, user.sub, dto.reason);
  }

  @Put(':id/resubmission')
  @ApiOperation({
    summary:
      'Corregir y reenviar una actividad rechazada (su dueño). Conserva el id y la fecha; vuelve a PENDING',
  })
  @ApiResponse({ status: 400, description: 'Datos inválidos, reto cerrado o no activo, o no cumple las reglas vigentes' })
  @ApiResponse({
    status: 403,
    description:
      'No puedes reenviar esta actividad | Solo se pueden reenviar actividades rechazadas | No participas en este reto',
  })
  @ApiResponse({ status: 404, description: 'Actividad no encontrada' })
  @ApiResponse({ status: 409, description: 'La actividad se está modificando; vuelve a intentarlo en unos segundos' })
  resubmit(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: ResubmitActivityDto,
  ) {
    return this.activities.resubmit(id, user.sub, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar actividad (propia si pendiente o rechazada, o admin; nunca en un reto cerrado)' })
  @ApiResponse({ status: 400, description: 'El reto está cerrado; sus actividades son definitivas' })
  @ApiResponse({
    status: 409,
    description:
      'El reto se está cerrando; vuelve a intentarlo en unos segundos | La actividad se está modificando; vuelve a intentarlo en unos segundos',
  })
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<void> {
    await this.activities.remove(id, user.sub, user.role);
  }
}
