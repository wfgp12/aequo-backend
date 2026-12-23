import { Module } from '@nestjs/common';
import { ConditionalModule, ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { SavingsModule } from './savings/savings.module.js';
import { AuthModule } from './auth/auth.module.js';
import { buildMongoUri } from './database/mongodb-uri.js';
import { CategoriesModule } from './categories/categories.module.js';
import { DebtsModule } from './debts/debts.module.js';
import { DebtSummaryModule } from './debt-summary/debt-summary.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { CardsModule } from './cards/cards.module.js';
import { TransactionsModule } from './transactions/transactions.module.js';
import { UsersModule } from './users/users.module.js';
import { DevSessionModule, isDevSessionEnabled } from './auth/dev-session.module.js';
import { ErrorsModule } from './common/errors.module.js';
import { BudgetsModule } from './budgets/budgets.module.js';
import { IncomesModule } from './incomes/incomes.module.js';
import { IndicatorsModule } from './indicators/indicators.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: buildMongoUri({
          user: config.getOrThrow<string>('MONGODB_USER'),
          password: config.getOrThrow<string>('MONGODB_PASSWORD'),
          host: config.getOrThrow<string>('MONGODB_HOST'),
        }),
      }),
    }),
    ErrorsModule,
    AuthModule,
    UsersModule,
    CategoriesModule,
    TransactionsModule,
    ReportsModule,
    SavingsModule,
    CardsModule,
    DebtsModule,
    DebtSummaryModule,
    BudgetsModule,
    IncomesModule,
    IndicatorsModule,
    ConditionalModule.registerWhen(DevSessionModule, isDevSessionEnabled),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
