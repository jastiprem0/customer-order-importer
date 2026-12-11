import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import { randomUUID } from 'node:crypto';
import {
  IMPORT_PREVIEW_STORE,
  type ImportPreview,
  type ImportPreviewStore,
  type ImportRow,
  type RowError,
} from './import-preview-store';
import { PRODUCT_CATALOG, type ProductCatalog } from './sql-product-catalog';
import {
  IMPORT_CONFIRMATION_STORE,
  type ConfirmationReceipt,
  type ImportConfirmationStore,
} from './import-confirmation-store';

const requiredHeaders = ['order_id', 'product_code', 'quantity'] as const;

@Injectable()
export class ImportsService {
  constructor(
    @Inject(PRODUCT_CATALOG) private readonly productCatalog: ProductCatalog,
    @Inject(IMPORT_PREVIEW_STORE) private readonly previewStore: ImportPreviewStore,
    @Inject(IMPORT_CONFIRMATION_STORE) private readonly confirmationStore: ImportConfirmationStore,
  ) {}

  async previewOrders(content: Buffer, filename: string, sizeInBytes: number): Promise<ImportPreview> {
    const [headers = [], ...orders] = this.parseOrders(content);
    const missingHeaders = requiredHeaders.filter((header) => !headers.includes(header));
    if (missingHeaders.length > 0) {
      throw new BadRequestException(`Missing required CSV headers: ${missingHeaders.join(', ')}.`);
    }
    if (requiredHeaders.some((header) => headers.indexOf(header) !== headers.lastIndexOf(header))) {
      throw new BadRequestException('Each required CSV header must appear exactly once.');
    }

    const orderIdColumn = headers.indexOf('order_id');
    const productCodeColumn = headers.indexOf('product_code');
    const quantityColumn = headers.indexOf('quantity');
    const uploadedCodes = new Set(orders.map((order) => order[productCodeColumn].trim()).filter(Boolean));
    const productCodes = await this.productCatalog.findExistingCodes([...uploadedCodes]);
    const rows: ImportRow[] = [];
    const rowErrors: RowError[] = [];
    let rowsNeedingCorrection = 0;

    for (const [index, order] of orders.entries()) {
      const row = index + 2;
      const orderId = order[orderIdColumn];
      const productCode = order[productCodeColumn];
      const quantity = order[quantityColumn];
      const errors: ImportRow['errors'] = [];

      if (!orderId.trim()) {
        errors.push({ field: 'order_id', reason: 'Order ID is required.' });
      }
      if (!productCodes.has(productCode.trim())) {
        errors.push({ field: 'product_code', reason: 'Product code is not in the catalog.' });
      }
      if (!/^\d*[1-9]\d*$/.test(quantity.trim())) {
        errors.push({ field: 'quantity', reason: 'Quantity must be a positive whole number.' });
      }
      if (errors.length > 0) {
        rowsNeedingCorrection++;
        rowErrors.push(...errors.map((error) => ({ row, ...error })));
      }
      rows.push({ row, orderId, productCode, quantity, errors });
    }

    const preview = {
      importId: randomUUID(),
      filename,
      sizeInBytes,
      totalRows: orders.length,
      readyRows: orders.length - rowsNeedingCorrection,
      rowsNeedingCorrection,
      rowErrors,
    };
    await this.previewStore.save(preview, rows);
    return preview;
  }

  async getPreview(id: string): Promise<ImportPreview> {
    const preview = await this.previewStore.get(id.toLowerCase());
    if (!preview) {
      throw new NotFoundException('Import preview not found.');
    }
    return preview;
  }

  async confirm(id: string): Promise<ConfirmationReceipt> {
    const result = await this.confirmationStore.confirm(id.toLowerCase());
    switch (result.status) {
      case 'confirmed':
        return result.receipt;
      case 'not_found':
        throw new NotFoundException('Import preview not found.');
      case 'invalid_preview':
        throw new ConflictException('This import has rows needing correction.');
      case 'duplicate_in_batch':
        throw new ConflictException('This import contains duplicate order IDs.');
      case 'order_conflict':
        throw new ConflictException('An order ID in this import was already confirmed by another batch.');
    }
  }

  private parseOrders(content: Buffer): string[][] {
    try {
      return parse(content, { bom: true, trim: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Could not read CSV records.';
      throw new BadRequestException(`Malformed orders CSV: ${detail}`);
    }
  }
}
