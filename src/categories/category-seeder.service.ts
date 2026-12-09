import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { DEFAULT_CATEGORIES } from './default-categories.js';
import { Category } from './category.schema.js';

/**
 * Siembra las categorías generales al arrancar, solo si todavía no existe ninguna. Así una base vacía queda
 * lista, repetir el arranque no duplica nada y, si el administrador cambia o renombra las generales, el
 * arranque no las vuelve a crear.
 */
@Injectable()
export class CategorySeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger(CategorySeeder.name);

  constructor(@InjectModel(Category.name) private readonly categories: Model<Category>) {}

  async onApplicationBootstrap(): Promise<void> {
    if ((await this.categories.countDocuments({ isDefault: true })) > 0) {
      return;
    }
    await this.categories.insertMany(
      DEFAULT_CATEGORIES.map((category) => ({
        userId: null,
        isDefault: true,
        isFallback: false,
        ...category,
      })),
    );
    this.logger.log(`Categorías generales sembradas: ${DEFAULT_CATEGORIES.length}`);
  }
}
