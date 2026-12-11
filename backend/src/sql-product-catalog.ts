import { Injectable } from '@nestjs/common';
import { runSqlCommand } from './sql-command';

export const PRODUCT_CATALOG = Symbol('PRODUCT_CATALOG');

export interface ProductCatalog {
  findExistingCodes(codes: readonly string[]): Promise<ReadonlySet<string>>;
}

@Injectable()
export class SqlProductCatalog implements ProductCatalog {
  async findExistingCodes(codes: readonly string[]): Promise<ReadonlySet<string>> {
    if (codes.length === 0) {
      return new Set();
    }

    const matchingCodes = await runSqlCommand<string[]>('find-product-codes.ps1', codes);
    return new Set(matchingCodes);
  }
}
