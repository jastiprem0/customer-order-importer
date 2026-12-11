import { Injectable } from '@nestjs/common';
import { runSqlCommand } from './sql-command';

export const IMPORT_CONFIRMATION_STORE = Symbol('IMPORT_CONFIRMATION_STORE');

export interface ConfirmationReceipt {
  importId: string;
  confirmedAt: string;
  ordersCreated: number;
}

export type ConfirmationResult =
  | { status: 'confirmed'; receipt: ConfirmationReceipt }
  | { status: 'not_found' | 'invalid_preview' | 'duplicate_in_batch' | 'order_conflict' };

export interface ImportConfirmationStore {
  confirm(importId: string): Promise<ConfirmationResult>;
}

@Injectable()
export class SqlImportConfirmationStore implements ImportConfirmationStore {
  confirm(importId: string): Promise<ConfirmationResult> {
    return runSqlCommand('confirm-import.ps1', importId);
  }
}
