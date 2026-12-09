import { AppModule } from '../app.module.js';
import { ErrorsModule } from './errors.module.js';

describe('ErrorsModule', () => {
  it('CA-ERR-10 AppModule importa ErrorsModule', () => {
    expect(Reflect.getMetadata('imports', AppModule)).toContain(ErrorsModule);
  });
});
