:ON ERROR EXIT
USE [master];
GO
IF DB_ID(N'CustomerOrderImporter') IS NULL
    CREATE DATABASE [CustomerOrderImporter];
GO
USE [CustomerOrderImporter];
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @lock_result int;
EXEC @lock_result = sys.sp_getapplock
    @Resource = N'CustomerOrderImporter.Products.Setup',
    @LockMode = N'Exclusive',
    @LockOwner = N'Transaction',
    @LockTimeout = 10000;
IF @lock_result < 0
    THROW 50001, 'Could not acquire the Products setup lock.', 1;

IF OBJECT_ID(N'dbo.Products', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Products (
        product_code nvarchar(128) COLLATE Latin1_General_100_BIN2 NOT NULL PRIMARY KEY,
        product_name nvarchar(255) NOT NULL
    );
END;

INSERT INTO dbo.Products (product_code, product_name)
SELECT seed.product_code, seed.product_name
FROM (VALUES
    (N'PEN-BLU', N'Blue pen'),
    (N'NOTE-A5', N'A5 notebook'),
    (N'ERASER', N'White eraser')
) AS seed (product_code, product_name)
WHERE NOT EXISTS (
    SELECT 1
    FROM dbo.Products AS existing WITH (UPDLOCK, HOLDLOCK)
    WHERE existing.product_code = seed.product_code
);

COMMIT TRANSACTION;
