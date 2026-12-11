# Customer Order File Importer

Retail order-entry staff use this tool to check a spreadsheet export before creating orders. It points to the spreadsheet rows that need correction, then saves the valid batch in one operation. A confirmation receipt lets staff retry safely if the connection drops.

![Actual order preview for the fictional sample CSV. It shows four rows, two ready and two needing correction, with errors on spreadsheet rows 4 and 5.](docs/order-preview.png)

## Windows setup

Use Windows PowerShell 5.1, Node.js 24 with its bundled npm, and a local SQL Server instance with Windows authentication. SQL Server 2022 Developer or newer is a suitable local setup. Install Microsoft's ODBC-based `sqlcmd` and its ODBC driver, then open a new terminal so `sqlcmd` is available on your PATH. Git is needed if you are cloning the project. An extracted source archive also works. [Node.js downloads](https://nodejs.org/en/download) · [SQL Server downloads](https://www.microsoft.com/en-us/sql-server/sql-server-downloads) · [Install sqlcmd](https://learn.microsoft.com/en-us/sql/tools/sqlcmd/sqlcmd-download-install?view=sql-server-ver17)

Run the commands below from the repository root. Use `npm.cmd` in PowerShell.

### 1. Install dependencies

```powershell
$PSVersionTable.PSVersion
node --version
npm.cmd --version
sqlcmd -?

npm.cmd --prefix .\backend ci
npm.cmd --prefix .\frontend ci
```

### 2. Set up SQL Server

The example uses the default local SQL Server instance over shared memory (`lpc:localhost`). Run setup as a Windows user with permission to create the database and its objects. If you use a named local instance, substitute your instance for `$sqlServer` here and use the same value in the backend terminal.

```powershell
$sqlServer = 'lpc:localhost'
foreach ($script in @('setup-products.sql', 'setup-imports.sql', 'setup-confirmation.sql')) {
    sqlcmd -S $sqlServer -E -C -b -i ".\backend\sql\$script"
    if ($LASTEXITCODE -ne 0) { throw "SQL setup failed at $script" }
}
```

Run the scripts in this order. They can be run again while keeping existing data.

1. [setup-products.sql](backend/sql/setup-products.sql) creates `CustomerOrderImporter` and seeds the three fictional products.
2. [setup-imports.sql](backend/sql/setup-imports.sql) adds the preview batches and saved rows.
3. [setup-confirmation.sql](backend/sql/setup-confirmation.sql) adds confirmed orders, receipts, and the confirmation procedure.

`-E` uses your Windows identity. `-C` trusts the server certificate for this local setup. Omit `-C` if SQL Server presents a certificate your machine already trusts.

### 3. Start the backend and frontend

In the first PowerShell window:

```powershell
$env:PORT = '3001'
$env:SQL_SERVER = 'lpc:localhost'
$env:SQL_DATABASE = 'CustomerOrderImporter'
$env:SQL_TRUST_SERVER_CERTIFICATE = 'true'
npm.cmd --prefix .\backend run build
npm.cmd --prefix .\backend start
```

The backend uses the Windows account running Node to connect to SQL Server. The database name above matches the setup scripts. Set `SQL_TRUST_SERVER_CERTIFICATE` to `true` only for a trusted local development instance with an untrusted certificate. With a trusted certificate, leave it unset. The API runs checked-in PowerShell scripts through `powershell.exe`, so your PowerShell policy must allow those scripts. No database credentials are required.

In a second PowerShell window at the repository root:

```powershell
Invoke-RestMethod http://127.0.0.1:3001/health
npm.cmd --prefix .\frontend run dev
```

The health route checks that the API is running. Use the upload workflow below to verify database access. Open [http://127.0.0.1:5173](http://127.0.0.1:5173) in your browser.

## Try it

1. Choose [samples/orders.csv](samples/orders.csv) and click **Preview orders**. The preview shows four rows, two ready and two needing correction. Spreadsheet row 4 uses `PEN-RED`, which is missing from the catalog. Spreadsheet row 5 has a blank quantity. The header is row 1.
2. Create a separate valid CSV in your temporary directory. Run this block for each new demo so the source order IDs are fresh.

   ```powershell
   $demoId = [guid]::NewGuid().ToString('N')
   $demoCsv = Join-Path $env:TEMP "demo-orders-$demoId.csv"
   @(
       'order_id,product_code,quantity'
       "DEMO-$demoId-A,PEN-BLU,2"
       "DEMO-$demoId-B,NOTE-A5,3"
   ) | Set-Content -LiteralPath $demoCsv -Encoding ascii
   $demoCsv
   ```

3. Choose that file, preview it, then click **Confirm import**. The receipt shows the import ID, confirmation time, and two orders created.
4. To try a retry, paste the receipt's import ID into PowerShell and send confirmation for that same batch again.

   ```powershell
   $importId = '<import ID from the receipt>'
   Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:3001/imports/$importId/confirm"
   ```

   The same import ID returns the stored receipt with the original confirmation time and order count. To see a conflict, choose the same CSV again, **Preview orders** to create a new batch, then click **Confirm import**. The new batch receives HTTP 409 because those source order IDs already exist. Generate a fresh demo file to run the walkthrough again.

## How it works

- **React and Vite** submit the selected CSV as the multipart `file` field and display validation errors and receipts. The Vite development proxy forwards `/imports` to NestJS on port 3001.
- **NestJS** parses the CSV, looks up distinct product codes together, and saves the preview and row errors. Retrieving a saved preview reads its original results.
- **SQL Server** stores the catalog, preview rows, confirmed orders, and receipts. Confirmation creates all orders and the receipt in one transaction. A unique source-order key prevents duplicates across batches.

The current scope is one retailer, one product per order row, and CSV input with `order_id`, `product_code`, and `quantity` headers.

## Tests and builds

```powershell
npm.cmd --prefix .\backend test
npm.cmd --prefix .\frontend run build
```

All 13 backend tests run without SQL Server or either development server. They use an in-process NestJS app with in-memory catalog, preview, and confirmation stores. The frontend build also runs without SQL Server.

### Verified on Windows

- With Windows PowerShell 5.1, Node.js 24.19.0, and npm 11.17.0, both `npm ci` installs succeeded in a clean source copy. The backend suite passed all 13 tests and the frontend build passed. Both npm startup scripts also started from that copy on alternate ports because the usual ports were occupied.
- The three SQL scripts ran in order against the existing local SQL Server 2025 database using ODBC `sqlcmd` and Windows authentication over shared memory. The SQL Server installation itself was already in place.
- Chrome exercised the walkthrough on ports 5173 and 3001. The sample produced both expected row errors, a fresh CSV created two orders, a same-ID retry returned the same receipt, and confirming a new batch with those IDs returned HTTP 409. The screenshot above is from that run.
