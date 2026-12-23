import { AppModule } from '../app.module.js';

// Paquete 105 (RF-48), CA-RF48-75: sin esto todas las pruebas pasarían con el módulo solo en el arnés y la aplicación
// real quedaría sin `GET /debt-summary` (precedentes: CA-RF43-30, CA-RF34-12). Se carga el módulo en la ejecución para que
// cada prueba falle por separado mientras no exista.
describe('DebtSummaryModule', () => {
  const load = async () => (await import('./debt-summary.module.js')).DebtSummaryModule;

  it('CA-RF48-75 AppModule importa DebtSummaryModule', async () => {
    const DebtSummaryModule = await load();

    expect(Reflect.getMetadata('imports', AppModule)).toContain(DebtSummaryModule);
  });

  it('CA-RF48-75 DebtSummaryModule publica el controlador de la ruta /debt-summary con un GET en su raíz', async () => {
    const DebtSummaryModule = await load();
    const controllers: (new (...args: never[]) => unknown)[] = Reflect.getMetadata('controllers', DebtSummaryModule) ?? [];
    const routes = controllers
      .filter((controller) => Reflect.getMetadata('path', controller) === 'debt-summary')
      .flatMap((controller) =>
        Object.getOwnPropertyNames(controller.prototype)
          .filter((name) => name !== 'constructor')
          // 0 = RequestMethod.GET en @nestjs/common
          .filter((name) => Reflect.getMetadata('method', (controller.prototype as Record<string, object>)[name]) === 0)
          .map((name) => Reflect.getMetadata('path', (controller.prototype as Record<string, object>)[name])),
      );

    expect(routes.length).toBeGreaterThan(0);
    expect(routes).toContain('/');
  });
});
