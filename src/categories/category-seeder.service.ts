import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { DEFAULT_CATEGORIES } from './default-categories.js';
import { Category } from './category.schema.js';

/**
 * Siembra las categorías generales al arrancar, solo si todavía no existe ninguna. Así una base vacía queda
 * lista, repetir el arranque no duplica nada y, si el administrador cambia o renombra las generales, el
 * arranque no las vuelve a crear. Si ya existen, solo completa el icono de las que no tengan el campo.
 */
@Injectable()
export class CategorySeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger(CategorySeeder.name);

  constructor(@InjectModel(Category.name) private readonly categories: Model<Category>) {}

  async onApplicationBootstrap(): Promise<void> {
    if ((await this.categories.countDocuments({ isDefault: true })) > 0) {
      await this.completeIcons();
      return;
    }
    await this.categories.insertMany(
      DEFAULT_CATEGORIES.map((category) => ({
        userId: null,
        isDefault: true,
        isFallback: false,
        icon: category.systemKey,
        ...category,
      })),
    );
    this.logger.log(`Categorías generales sembradas: ${DEFAULT_CATEGORIES.length}`);
  }

  /** Generales anteriores al icono: el de su `systemKey`, sin pisar un valor que ya esté guardado. */
  private async completeIcons(): Promise<void> {
    for (const { systemKey } of DEFAULT_CATEGORIES) {
      await this.categories.updateMany(
        { isDefault: true, systemKey, icon: { $exists: false } },
        { $set: { icon: systemKey } },
      );
    }
  }
}
