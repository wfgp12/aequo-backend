import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '../../transactions/transaction.enums.js';
import { CATEGORY_ICONS, type CategoryIcon } from '../category.schema.js';

/** Lo mínimo de una categoría: lo que va dentro de cada transacción para mostrar su nombre sin otra petición. */
export class CategorySummaryDto {
  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34ce',
    description: 'Identificador de la categoría (ObjectId de MongoDB).',
  })
  id: string;

  @ApiProperty({
    type: String,
    example: 'Alimentación',
    description:
      'Nombre de la categoría, sin espacios en los extremos. Es el respaldo si el cliente no traduce `systemKey`.',
  })
  name: string;

  @ApiProperty({
    enum: Object.values(TransactionType),
    example: 'EXPENSE',
    description: 'Tipo de movimiento al que aplica. Una categoría solo se usa en movimientos de su mismo tipo.',
  })
  type: TransactionType;

  @ApiProperty({
    type: Boolean,
    example: false,
    description:
      'true = categoría general del sistema (la define el administrador): no se puede editar ni eliminar. false = personalizada del usuario.',
  })
  isDefault: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'FOOD',
    description:
      'Clave estable de las generales del sistema (FOOD, TRANSPORT, HOME, HEALTH, SALARY, OTHER_EXPENSES, OTHER_INCOME) para que el cliente traduzca el nombre según el idioma del dispositivo. null en las categorías personalizadas.',
  })
  systemKey: string | null;

  @ApiProperty({
    enum: [...CATEGORY_ICONS],
    example: 'FOOD',
    description: 'Clave del icono; siempre una de la lista. El dibujo de cada clave vive en el cliente.',
  })
  icon: CategoryIcon;
}

export class CategoryResponseDto extends CategorySummaryDto {
  @ApiProperty({
    type: Number,
    example: 12,
    minimum: 0,
    description:
      'Cantidad de transacciones del usuario autenticado que usan esta categoría. En una categoría general cuenta solo las del propio usuario.',
  })
  entries: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    description:
      'Veces que el usuario autenticado ha usado la categoría: sus movimientos más sus compras con tarjeta, de cualquier fecha, sin avances en efectivo. Sirve para ordenar las categorías al registrar: de mayor a menor y, en empate, en el orden recibido.',
    example: 5,
  })
  usageCount: number;
}
