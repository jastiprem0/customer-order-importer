require('reflect-metadata');

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { after, before, describe, test } = require('node:test');
const { Test } = require('@nestjs/testing');
const { AppModule } = require('../dist/app.module');
const { PRODUCT_CATALOG } = require('../dist/sql-product-catalog');
const { IMPORT_PREVIEW_STORE } = require('../dist/import-preview-store');
const { IMPORT_CONFIRMATION_STORE } = require('../dist/import-confirmation-store');

const orderHeaders = 'order_id,product_code,quantity';
const sampleOrdersPath = join(__dirname, '../../samples/orders.csv');

describe('Import previews', () => {
  let app;
  let previewUrl;
  let importsUrl;
  let catalogLookups = 0;
  const savedPreviews = new Map();
  const receipts = new Map();
  const confirmedOrders = new Map();

  before(async () => {
    const catalog = new Set(['PEN-BLU', 'NOTE-A5', 'ERASER']);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PRODUCT_CATALOG)
      .useValue({
        async findExistingCodes(codes) {
          catalogLookups++;
          return new Set(codes.filter((code) => catalog.has(code)));
        },
      })
      .overrideProvider(IMPORT_PREVIEW_STORE)
      .useValue({
        async save(preview, rows) {
          savedPreviews.set(preview.importId, structuredClone({ preview, rows }));
        },
        async get(importId) {
          const saved = savedPreviews.get(importId);
          if (!saved) return null;
          const rowErrors = saved.rows.flatMap(({ row, errors }) =>
            errors.map((error) => ({ row, ...error })),
          );
          return { ...saved.preview, rowErrors };
        },
      })
      .overrideProvider(IMPORT_CONFIRMATION_STORE)
      .useValue({
        async confirm(importId) {
          const saved = savedPreviews.get(importId);
          if (!saved) return { status: 'not_found' };
          const existing = receipts.get(importId);
          if (existing) return { status: 'confirmed', receipt: existing };
          if (saved.preview.rowsNeedingCorrection) return { status: 'invalid_preview' };
          const orderIds = new Set(saved.rows.map(({ orderId }) => orderId.trim()));
          if (orderIds.size !== saved.rows.length) return { status: 'duplicate_in_batch' };
          if ([...orderIds].some((id) => confirmedOrders.has(id))) {
            return { status: 'order_conflict' };
          }
          for (const id of orderIds) confirmedOrders.set(id, importId);
          const receipt = { importId, confirmedAt: new Date().toISOString(), ordersCreated: orderIds.size };
          receipts.set(importId, receipt);
          return { status: 'confirmed', receipt };
        },
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    importsUrl = `${await app.getUrl()}/imports`;
    previewUrl = `${importsUrl}/preview`;
  });

  after(async () => {
    await app?.close();
  });

  async function uploadCsv(csv, filename = 'orders.csv') {
    const form = new FormData();
    form.set('file', new Blob([csv], { type: 'text/csv' }), filename);
    return fetch(previewUrl, { method: 'POST', body: form });
  }

  async function uploadOrders(...rows) {
    const response = await uploadCsv([orderHeaders, ...rows].join('\n'));
    assert.equal(response.status, 200);
    return response.json();
  }

  function confirm(importId) {
    return fetch(`${importsUrl}/${importId}/confirm`, { method: 'POST' });
  }

  test('previews the sample and reports errors on spreadsheet rows 4 and 5', async () => {
    const csv = await readFile(sampleOrdersPath);
    const response = await uploadCsv(csv);

    assert.equal(response.status, 200);
    const preview = await response.json();
    assert.equal(preview.filename, 'orders.csv');
    assert.equal(preview.sizeInBytes, csv.length);
    assert.equal(preview.totalRows, 4);
    assert.equal(preview.readyRows, 2);
    assert.equal(preview.rowsNeedingCorrection, 2);
    assert.deepEqual(preview.rowErrors.map(({ row, field }) => ({ row, field })), [
      { row: 4, field: 'product_code' },
      { row: 5, field: 'quantity' },
    ]);
  });

  test('marks every order ready when all rows are valid', async () => {
    const csv = [orderHeaders, 'ORD-201,PEN-BLU,1', 'ORD-202,NOTE-A5,3'].join('\n');
    const response = await uploadCsv(csv);

    assert.equal(response.status, 200);
    const preview = await response.json();
    assert.equal(preview.totalRows, 2);
    assert.equal(preview.readyRows, 2);
    assert.equal(preview.rowsNeedingCorrection, 0);
    assert.deepEqual(preview.rowErrors, []);
  });

  test('returns HTTP 400 and names the missing quantity header', async () => {
    const response = await uploadCsv('order_id,product_code\nORD-201,PEN-BLU');

    assert.equal(response.status, 400);
    const error = await response.json();
    assert.match(error.message, /missing required CSV headers:\s*quantity\b/i);
  });

  test('flags quantities of 0, -1, and 1.5 on their respective rows', async () => {
    const csv = [
      orderHeaders,
      'ORD-201,PEN-BLU,0',
      'ORD-202,PEN-BLU,-1',
      'ORD-203,PEN-BLU,1.5',
    ].join('\n');
    const response = await uploadCsv(csv);

    assert.equal(response.status, 200);
    const preview = await response.json();
    assert.equal(preview.totalRows, 3);
    assert.equal(preview.readyRows, 0);
    assert.equal(preview.rowsNeedingCorrection, 3);
    assert.deepEqual(preview.rowErrors.map(({ row, field }) => ({ row, field })), [
      { row: 2, field: 'quantity' },
      { row: 3, field: 'quantity' },
      { row: 4, field: 'quantity' },
    ]);
  });

  test('saves uploaded values and retrieves the original preview without consulting the catalog', async () => {
    const response = await uploadCsv(`${orderHeaders}\nORD-501,UNKNOWN,001\nORD-502,PEN-BLU,`);
    assert.equal(response.status, 200);
    const preview = await response.json();
    assert.match(preview.importId, /^[0-9a-f-]{36}$/);

    const saved = savedPreviews.get(preview.importId);
    assert.deepEqual(saved.rows.map(({ row, orderId, productCode, quantity }) =>
      [row, orderId, productCode, quantity]), [
      [2, 'ORD-501', 'UNKNOWN', '001'],
      [3, 'ORD-502', 'PEN-BLU', ''],
    ]);
    const lookupsBeforeGet = catalogLookups;

    const retrieved = await fetch(`${importsUrl}/${preview.importId}`);
    assert.equal(retrieved.status, 200);
    assert.deepEqual(await retrieved.json(), preview);
    assert.equal(catalogLookups, lookupsBeforeGet);
  });

  test('returns HTTP 404 for an unknown import ID', async () => {
    const response = await fetch(`${importsUrl}/${randomUUID()}`);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, 'Import preview not found.');
  });

  test('creates no batch for malformed CSV or a missing required header', async () => {
    const countBeforeUpload = savedPreviews.size;
    for (const rejectedCsv of [
      `${orderHeaders}\n"unclosed,PEN-BLU,1`,
      'order_id,product_code\nORD-501,PEN-BLU',
    ]) {
      const response = await uploadCsv(rejectedCsv);
      assert.equal(response.status, 400);
      assert.equal(savedPreviews.size, countBeforeUpload);
    }
  });

  test('confirms all saved rows and returns a receipt', async () => {
    const preview = await uploadOrders('CONF-101,PEN-BLU,2', 'CONF-102,NOTE-A5,3');
    const response = await confirm(preview.importId);
    assert.equal(response.status, 200);
    const receipt = await response.json();
    assert.equal(receipt.importId, preview.importId);
    assert.equal(receipt.ordersCreated, 2);
    assert.equal(new Date(receipt.confirmedAt).toISOString(), receipt.confirmedAt);
    assert.equal(confirmedOrders.get('CONF-101'), preview.importId);
    assert.equal(confirmedOrders.get('CONF-102'), preview.importId);
  });

  test('returns the same confirmation receipt on retry', async () => {
    const preview = await uploadOrders('CONF-201,PEN-BLU,2');
    const first = await confirm(preview.importId);
    assert.equal(first.status, 200);
    const orderCount = confirmedOrders.size;
    const retry = await confirm(preview.importId);
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), await first.json());
    assert.equal(confirmedOrders.size, orderCount);
  });

  test('rejects confirmation when saved rows need correction', async () => {
    const preview = await uploadOrders('CONF-301,UNKNOWN,1', 'CONF-302,PEN-BLU,1');
    const response = await confirm(preview.importId);
    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /rows needing correction/i);
    assert.equal(confirmedOrders.has('CONF-302'), false);
    assert.equal(receipts.has(preview.importId), false);
  });

  test('returns HTTP 404 when confirming an unknown import ID', async () => {
    const response = await confirm(randomUUID());
    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, 'Import preview not found.');
  });

  test('rejects duplicate source IDs within one batch', async () => {
    const preview = await uploadOrders('CONF-401,PEN-BLU,1', 'CONF-401,NOTE-A5,2');
    const response = await confirm(preview.importId);
    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /duplicate order IDs/i);
    assert.equal(confirmedOrders.has('CONF-401'), false);
    assert.equal(receipts.has(preview.importId), false);
  });

  test('creates zero orders when another batch has already confirmed an order ID', async () => {
    const original = await uploadOrders('CONF-501,PEN-BLU,2');
    const first = await confirm(original.importId);
    assert.equal(first.status, 200);
    await first.json();
    const conflicting = await uploadOrders('CONF-502,NOTE-A5,1', 'CONF-501,PEN-BLU,2');
    const orderCount = confirmedOrders.size;
    const response = await confirm(conflicting.importId);
    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /already confirmed/i);
    assert.equal(confirmedOrders.size, orderCount);
    assert.equal(confirmedOrders.has('CONF-502'), false);
    assert.equal(receipts.has(conflicting.importId), false);
  });
});
