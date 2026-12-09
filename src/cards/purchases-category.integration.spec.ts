import {
  USER_ID,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.3 (RF-26, RF-12): al eliminar una categoría personalizada, sus compras pasan a la categoría de respaldo.
describe('DELETE /categorias/:id: categorías usadas por compras (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF26-65 eliminar una categoría usada por compras las reasigna a la de respaldo de egresos', async () => {
    const visa = await e.seedCard();
    const pets = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);
    const ofHome = await e.createPurchase(
      visa,
      e.basePurchase({ description: 'Nevera' }),
    );
    const ofPets = await e.createPurchase(
      visa,
      e.basePurchase({ description: 'Cama', categoryId: pets.id }),
    );

    const response = await e.deleteCategory(pets.id);

    expect(response.status).toBe(204);
    expect(e.categories.docs.map((doc) => String(doc._id))).not.toContain(
      pets.id,
    );
    const reassigned = await e.getPurchase(visa, ofPets.body.id);
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.categoryId).toBe(e.otherExpenses.id);
    const intact = await e.getPurchase(visa, ofHome.body.id);
    expect(intact.body.categoryId).toBe(e.home.id);
    expect(e.purchases.docs).toHaveLength(2);
  });
});
