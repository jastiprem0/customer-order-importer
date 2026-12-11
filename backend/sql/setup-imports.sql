:ON ERROR EXIT
USE [CustomerOrderImporter];
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @lock_result int;
EXEC @lock_result = sys.sp_getapplock
    @Resource = N'CustomerOrderImporter.Imports.Setup',
    @LockMode = N'Exclusive',
    @LockOwner = N'Transaction',
    @LockTimeout = 10000;
IF @lock_result < 0
    THROW 50002, 'Could not acquire the imports setup lock.', 1;

IF OBJECT_ID(N'dbo.ImportBatches', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ImportBatches (
        import_id uniqueidentifier NOT NULL PRIMARY KEY,
        filename nvarchar(max) NOT NULL,
        size_in_bytes int NOT NULL,
        total_rows int NOT NULL,
        ready_rows int NOT NULL,
        rows_needing_correction int NOT NULL,
        created_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
END;

IF OBJECT_ID(N'dbo.ImportRows', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ImportRows (
        import_id uniqueidentifier NOT NULL REFERENCES dbo.ImportBatches(import_id),
        row_number int NOT NULL,
        order_id nvarchar(max) NOT NULL,
        product_code nvarchar(max) NOT NULL,
        quantity nvarchar(max) NOT NULL,
        validation_errors nvarchar(max) NOT NULL CHECK (ISJSON(validation_errors) = 1),
        PRIMARY KEY (import_id, row_number)
    );
END;

COMMIT TRANSACTION;
