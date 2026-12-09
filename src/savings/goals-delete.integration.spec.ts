import mongoose from 'mongoose';
import {
  MESSAGES,
  OTHER_USER_ID,
  useGoalsEnvironment,
} from '../../test/savings/goals-harness.js';

const ERROR_404 = {
  statusCode: 404,
  message: MESSAGES.notFound,
  error: 'Not Found',
};
const ERROR_409 = {
  statusCode: 409,
  message: MESSAGES.withSavings,
  error: 'Conflict',
};
const missingId = () => new mongoose.Types.ObjectId().toString();

describe('DELETE /savings/goals/:id (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useGoalsEnvironment();

  it('CA-RF21-58 elimina una meta propia sin ahorro registrado: 204 sin cuerpo, y deja de existir y de listarse', async () => {
    const id = await environment.seed({ actualSavings: 0 });

    const { status, text } = await environment.remove(id);

    expect(status).toBe(204);
    expect(text).toBe('');
    expect(environment.saved(id)).toBeUndefined();
    expect((await environment.list()).body).toEqual({ items: [] });
    const query = await environment.get(id);
    expect(query.status).toBe(404);
  });

  it('CA-RF21-59 eliminar de nuevo una meta ya eliminada responde 404', async () => {
    const id = await environment.seed();
    await environment.remove(id).expect(204);

    const { status, body } = await environment.remove(id);

    expect(status).toBe(404);
    expect(body).toEqual(ERROR_404);
  });

  it('CA-RF21-60 tras eliminar, el usuario puede volver a definir la meta de ese mes', async () => {
    const id = await environment.seed({ period: '2026-11' });
    await environment.remove(id).expect(204);

    const { status, body } = await environment.create({
      goalType: 'FIXED_AMOUNT',
      targetValue: 300000,
      period: '2026-11',
    });

    expect(status).toBe(201);
    expect(body.period).toBe('2026-11');
  });

  it('CA-RF21-61 eliminar la meta de otro usuario (incluso con ahorro) o una inexistente responde 404, nunca 409, y la meta ajena sigue existiendo', async () => {
    const ofOther = await environment.seed(
      { period: '2026-11', actualSavings: 150000 },
      OTHER_USER_ID,
    );

    const foreign = await environment.remove(ofOther);
    const nonexistent = await environment.remove(missingId());

    expect(foreign.status).toBe(404);
    expect(foreign.body).toEqual(ERROR_404);
    expect(nonexistent.status).toBe(404);
    expect(nonexistent.body).toEqual(ERROR_404);
    expect(environment.saved(ofOther)).toBeDefined();
  });

  it('CA-RF21-62 las metas de meses pasados se pueden editar y eliminar', async () => {
    const id = await environment.seed({ period: '2026-01', actualSavings: 0 });

    const edition = await environment.update(id, { targetValue: 30 });
    const deletion = await environment.remove(id);

    expect(edition.status).toBe(200);
    expect(edition.body.targetValue).toBe(30);
    expect(deletion.status).toBe(204);
    expect(environment.saved(id)).toBeUndefined();
  });

  it('CA-RF21-76 no se elimina una meta con ahorro registrado (positivo o negativo): 409, sigue intacta, y con actualSavings en 0 ya se puede', async () => {
    const withGain = await environment.seed({
      period: '2026-10',
      actualSavings: 150000,
    });
    const withLoss = await environment.seed({
      period: '2026-11',
      actualSavings: -25000,
    });

    for (const id of [withGain, withLoss]) {
      const { status, body } = await environment.remove(id);
      expect(status).toBe(409);
      expect(body).toEqual(ERROR_409);
      expect(environment.saved(id)).toBeDefined();
      expect((await environment.get(id)).status).toBe(200);
    }
    expect(environment.saved(withGain)?.actualSavings).toBe(150000);
    expect(environment.saved(withLoss)?.actualSavings).toBe(-25000);

    await environment.update(withGain, { actualSavings: 0 }).expect(200);
    const after = await environment.remove(withGain);

    expect(after.status).toBe(204);
    expect(environment.saved(withGain)).toBeUndefined();
  });
});
