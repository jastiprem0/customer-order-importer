import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';
import { PRODUCT_CATALOG, SqlProductCatalog } from './sql-product-catalog';
import { IMPORT_PREVIEW_STORE, SqlImportPreviewStore } from './import-preview-store';
import { IMPORT_CONFIRMATION_STORE, SqlImportConfirmationStore } from './import-confirmation-store';

@Module({
  controllers: [HealthController, ImportsController],
  providers: [
    ImportsService,
    { provide: PRODUCT_CATALOG, useClass: SqlProductCatalog },
    { provide: IMPORT_PREVIEW_STORE, useClass: SqlImportPreviewStore },
    { provide: IMPORT_CONFIRMATION_STORE, useClass: SqlImportConfirmationStore },
  ],
})
export class AppModule {}
