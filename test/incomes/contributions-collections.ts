import { ContributionSettingsSchema } from '../../src/incomes/contribution-settings.schema.js';
import { InMemoryCollection } from '../common/in-memory-collection.js';
import { uniqueIndexesOf } from './incomes-collections.js';

/**
 * `contributionsettings` en memoria sobre el esquema real (paquete 7.2.2, RF-45). Hace cumplir los índices únicos que
 * DECLARA el esquema (`userId` único): si el servicio no se apoya en uno, la prueba de guardados simultáneos lo detecta
 * como lo haría la base. Vive en test/ (no es producción).
 */
export class InMemoryContributionSettings extends InMemoryCollection {
  constructor() {
    super(ContributionSettingsSchema, 'ContributionSettings', uniqueIndexesOf(ContributionSettingsSchema));
  }
}
