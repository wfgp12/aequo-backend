import { AppModule } from '../app.module.js';
import { IndicatorsModule } from './indicators.module.js';

// Paquete 7.3.1 (RF-43), CA-RF43-30 (añadido tras la compuerta A, 2026-12-18): sin esto todas las pruebas pasarían con el
// módulo solo en el arnés y la aplicación real quedaría sin `GET /indicators` (precedentes: CA-RF34-12, CA-RF39-14).
describe('IndicatorsModule', () => {
  it('CA-RF43-30 AppModule importa IndicatorsModule', () => {
    expect(Reflect.getMetadata('imports', AppModule)).toContain(IndicatorsModule);
  });

  it('CA-RF43-30 IndicatorsModule publica el controlador de la ruta /indicators con un GET', () => {
    const controllers: (new (...args: never[]) => unknown)[] = Reflect.getMetadata('controllers', IndicatorsModule) ?? [];
    const routes = controllers
      .filter((controller) => Reflect.getMetadata('path', controller) === 'indicators')
      .flatMap((controller) =>
        Object.getOwnPropertyNames(controller.prototype)
          .filter((name) => name !== 'constructor')
          // 0 = RequestMethod.GET en @nestjs/common
          .filter((name) => Reflect.getMetadata('method', (controller.prototype as Record<string, object>)[name]) === 0)
          .map((name) => Reflect.getMetadata('path', (controller.prototype as Record<string, object>)[name])),
      );

    // El GET cuelga directo de /indicators: su ruta propia es la raíz.
    expect(routes.length).toBeGreaterThan(0);
    expect(routes).toContain('/');
  });
});
