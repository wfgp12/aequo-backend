import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { isDuplicateKey } from '../budgets/budget-errors.js';
import { ReportsService } from '../reports/reports.service.js';
import { ContributionSettings } from './contribution-settings.schema.js';
import { calculateContributions, type ContributionInput } from './contributions.js';
import type { ContributionSettingsResponseDto, ContributionsSummaryResponseDto } from './dto/contribution-response.dto.js';
import type { PutContributionSettingsDto } from './dto/contribution-settings.dto.js';

/** Lo que el usuario tiene mientras no guarda nada (D60): desactivado y en ceros. Nada se crea al consultarlo. */
const DEFAULTS: ContributionInput = {
  active: false,
  contributionBase: 0,
  healthPercentage: 0,
  pensionPercentage: 0,
  arlPercentage: 0,
};

/** Lo que el cliente puede ver: sin `_id`, `__v`, `createdAt` ni `userId`. */
function toSettingsResponse(settings: ContributionInput, updatedAt: Date | null): ContributionSettingsResponseDto {
  return {
    active: settings.active,
    contributionBase: settings.contributionBase,
    healthPercentage: settings.healthPercentage,
    pensionPercentage: settings.pensionPercentage,
    arlPercentage: settings.arlPercentage,
    updatedAt: updatedAt?.toISOString() ?? null,
  };
}

@Injectable()
export class ContributionsService {
  constructor(
    @InjectModel(ContributionSettings.name) private readonly settings: Model<ContributionSettings>,
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  /** La configuración del usuario o, si nunca guardó una, los valores iniciales. No escribe nada. */
  async get(userId: string): Promise<ContributionSettingsResponseDto> {
    const stored = await this.find(userId);
    return stored ? toSettingsResponse(stored, stored.updatedAt) : toSettingsResponse(DEFAULTS, null);
  }

  /**
   * Crea o reemplaza la configuración del usuario (RF-45). Es un `upsert` sobre el índice único de `userId`: repetirlo
   * es inofensivo y el cuerpo entra completo (un solo documento, nunca una mezcla de dos guardados).
   */
  async save(userId: string, dto: PutContributionSettingsDto): Promise<ContributionSettingsResponseDto> {
    const filter = { userId: new Types.ObjectId(userId) };
    const upsert = () => this.settings.findOneAndUpdate(filter, { $set: { ...dto } }, { upsert: true, returnDocument: 'after' });
    // Dos guardados a la vez de un usuario nuevo: el índice único frena al segundo, que reintenta y actualiza.
    // ponytail: copia de BudgetsService.define; si aparece un tercer upsert igual, extraer un helper compartido.
    const saved = await upsert().catch((error: unknown) => {
      if (!isDuplicateKey(error)) throw error;
      return upsert();
    });
    return toSettingsResponse(saved, saved.updatedAt);
  }

  /**
   * Los aportes del mes y el ingreso propio neto (RF-45, D59). Se calcula al consultar con la configuración de hoy: no
   * se guarda nada por mes, así que aplica también a los meses pasados (D64). El ingreso propio es el `income` del
   * reporte del mes; sin `month`, el mes actual en la zona dada.
   */
  async summary(userId: string, month: string | undefined, zone: string): Promise<ContributionsSummaryResponseDto> {
    const [{ from, income }, stored] = await Promise.all([
      this.reports.getByPeriod(userId, { month }, zone),
      this.find(userId),
    ]);
    const settings = stored ?? DEFAULTS;
    // `from` llega como YYYY-MM-DD (primer día del mes), de ahí que los primeros 7 caracteres sean el mes.
    return { period: from.slice(0, 7), active: settings.active, ownIncome: income, ...calculateContributions(settings, income) };
  }

  private find(userId: string) {
    return this.settings.findOne({ userId: new Types.ObjectId(userId) });
  }
}
