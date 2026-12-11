import { Injectable } from '@nestjs/common';
import { runSqlCommand } from './sql-command';

export const IMPORT_PREVIEW_STORE = Symbol('IMPORT_PREVIEW_STORE');

export interface RowError {
  row: number;
  field: 'order_id' | 'product_code' | 'quantity';
  reason: string;
}

export interface ImportPreview {
  importId: string;
  filename: string;
  sizeInBytes: number;
  totalRows: number;
  readyRows: number;
  rowsNeedingCorrection: number;
  rowErrors: RowError[];
}

export interface ImportRow {
  row: number;
  orderId: string;
  productCode: string;
  quantity: string;
  errors: Omit<RowError, 'row'>[];
}

export interface ImportPreviewStore {
  save(preview: ImportPreview, rows: ImportRow[]): Promise<void>;
  get(importId: string): Promise<ImportPreview | null>;
}

@Injectable()
export class SqlImportPreviewStore implements ImportPreviewStore {
  async save({ rowErrors, ...batch }: ImportPreview, rows: ImportRow[]): Promise<void> {
    await runSqlCommand<null>('import-previews.ps1', { ...batch, rows }, ['-Operation', 'Save']);
  }

  get(importId: string): Promise<ImportPreview | null> {
    return runSqlCommand('import-previews.ps1', importId, ['-Operation', 'Get']);
  }
}
