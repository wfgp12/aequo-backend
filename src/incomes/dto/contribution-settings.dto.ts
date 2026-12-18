import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { ContributionBase, Percentage, PercentagesSum } from './contribution-validators.js';

/** Body de `PUT /contributions/settings`: los cinco campos, todos obligatorios (la pantalla envía el formulario completo). */
export class PutContributionSettingsDto {
  @ApiProperty({
    type: Boolean,
    example: true,
    description:
      '`true` para descontar los aportes del ingreso propio en el resumen; `false` para no descontar nada. Desactivar conserva la base y los porcentajes, que se validan igual.',
  })
  @IsBoolean({ message: 'active debe ser verdadero o falso' })
  active: boolean;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: MAX_AMOUNT,
    example: 2000000,
    description:
      'Base de cotización mensual en pesos colombianos, sobre la que se aplican los tres porcentajes. La define el usuario y no depende del ingreso registrado. De 0 a 999.999.999.999 y con 2 decimales como mucho.',
  })
  @ContributionBase('contributionBase')
  contributionBase: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: 100,
    example: 4,
    description: 'Porcentaje de salud sobre la base, de 0 a 100 y con 3 decimales como mucho.',
  })
  @Percentage('healthPercentage')
  healthPercentage: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: 100,
    example: 4,
    description: 'Porcentaje de pensión sobre la base, de 0 a 100 y con 3 decimales como mucho.',
  })
  @Percentage('pensionPercentage')
  pensionPercentage: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: 100,
    example: 0.522,
    description:
      'Porcentaje de ARL (riesgos laborales) sobre la base, de 0 a 100 y con 3 decimales como mucho. Los tres porcentajes juntos no pueden sumar más de 100.',
  })
  @Percentage('arlPercentage')
  @PercentagesSum()
  arlPercentage: number;
}

/** `GET` y `PUT /contributions/settings` no admiten parámetros: existe para que el ValidationPipe estricto rechace cualquiera. */
export class ContributionSettingsQueryDto {}

/** Query de `GET /contributions/summary`: solo `month`, opcional. */
export class ContributionsSummaryQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-12',
    description:
      'Mes a calcular, `YYYY-MM`. Sin él, el mes actual según el header `X-Time-Zone` (UTC si no se envía).',
  })
  @IsOptional()
  @CalendarMonth('month')
  month?: string;
}
