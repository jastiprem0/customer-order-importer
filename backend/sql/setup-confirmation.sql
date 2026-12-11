:ON ERROR EXIT
USE [CustomerOrderImporter];
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @lock_result int;
EXEC @lock_result = sys.sp_getapplock
    @Resource = N'CustomerOrderImporter.Confirmation.Setup',
    @LockMode = N'Exclusive',
    @LockOwner = N'Transaction',
    @LockTimeout = 10000;
IF @lock_result < 0
    THROW 50003, 'Could not acquire the confirmation setup lock.', 1;

IF OBJECT_ID(N'dbo.ConfirmedOrders', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ConfirmedOrders (
        import_id uniqueidentifier NOT NULL,
        row_number int NOT NULL,
        source_order_id nvarchar(max) COLLATE Latin1_General_100_BIN2 NOT NULL,
        source_order_key binary(32) NOT NULL,
        product_code nvarchar(max) NOT NULL,
        quantity nvarchar(max) NOT NULL,
        PRIMARY KEY (import_id, row_number),
        FOREIGN KEY (import_id, row_number) REFERENCES dbo.ImportRows(import_id, row_number),
        CONSTRAINT UQ_ConfirmedOrders_SourceOrderKey UNIQUE (source_order_key),
        CONSTRAINT CK_ConfirmedOrders_SourceOrderKey CHECK (
            source_order_key = HASHBYTES('SHA2_256', source_order_id)
        )
    );
END;

IF OBJECT_ID(N'dbo.ImportConfirmations', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ImportConfirmations (
        import_id uniqueidentifier NOT NULL PRIMARY KEY REFERENCES dbo.ImportBatches(import_id),
        confirmed_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        orders_created int NOT NULL
    );
END;

COMMIT TRANSACTION;
GO
CREATE OR ALTER PROCEDURE dbo.ConfirmImport @id uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @status varchar(20) = 'confirmed';
    DECLARE @rows_needing_correction int;
    DECLARE @orders_created int;
    DECLARE @lock_result int;
    -- Match the whitespace trimmed by the preview's JavaScript validation.
    DECLARE @whitespace nvarchar(25) = NCHAR(9) + NCHAR(10) + NCHAR(11) + NCHAR(12)
        + NCHAR(13) + NCHAR(32) + NCHAR(160) + NCHAR(5760) + NCHAR(8192)
        + NCHAR(8193) + NCHAR(8194) + NCHAR(8195) + NCHAR(8196) + NCHAR(8197)
        + NCHAR(8198) + NCHAR(8199) + NCHAR(8200) + NCHAR(8201) + NCHAR(8202)
        + NCHAR(8232) + NCHAR(8233) + NCHAR(8239) + NCHAR(8287) + NCHAR(12288) + NCHAR(65279);

    BEGIN TRY
        BEGIN TRANSACTION;

        SELECT @rows_needing_correction = rows_needing_correction
        FROM dbo.ImportBatches WITH (UPDLOCK, HOLDLOCK)
        WHERE import_id = @id;

        IF @rows_needing_correction IS NULL
            SET @status = 'not_found';
        ELSE IF EXISTS (SELECT 1 FROM dbo.ImportConfirmations WHERE import_id = @id)
            SET @status = 'confirmed';
        ELSE IF @rows_needing_correction > 0
            SET @status = 'invalid_preview';
        ELSE
        BEGIN
            SELECT row_number, normalized.source_order_id,
                   CONVERT(binary(32), HASHBYTES('SHA2_256', normalized.source_order_id)) AS source_order_key,
                   TRIM(@whitespace FROM product_code) AS product_code,
                   TRIM(@whitespace FROM quantity) AS quantity
            INTO #orders
            FROM dbo.ImportRows
            CROSS APPLY (VALUES (TRIM(@whitespace FROM order_id COLLATE Latin1_General_100_BIN2)))
                AS normalized(source_order_id)
            WHERE import_id = @id;

            IF EXISTS (SELECT 1 FROM #orders GROUP BY source_order_key HAVING COUNT(*) > 1)
                SET @status = 'duplicate_in_batch';
            ELSE
            BEGIN
                -- Serialize the conflict check and insertion across different batches.
                EXEC @lock_result = sys.sp_getapplock
                    @Resource = N'CustomerOrderImporter.ConfirmedOrders',
                    @LockMode = N'Exclusive',
                    @LockOwner = N'Transaction',
                    @LockTimeout = 8000;
                IF @lock_result < 0
                    THROW 50004, 'Could not acquire the order confirmation lock.', 1;

                IF EXISTS (
                    SELECT 1 FROM #orders AS pending
                    JOIN dbo.ConfirmedOrders AS confirmed
                      ON confirmed.source_order_key = pending.source_order_key
                )
                    SET @status = 'order_conflict';
                ELSE
                BEGIN
                    INSERT INTO dbo.ConfirmedOrders (
                        import_id, row_number, source_order_id, source_order_key, product_code, quantity
                    )
                    SELECT @id, row_number, source_order_id, source_order_key, product_code, quantity FROM #orders;
                    SET @orders_created = @@ROWCOUNT;

                    INSERT INTO dbo.ImportConfirmations (import_id, orders_created)
                    VALUES (@id, @orders_created);
                END;
            END;
        END;

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;

    SELECT @status AS status,
           LOWER(CONVERT(char(36), import_id)) AS importId,
           STUFF(CONVERT(char(23), confirmed_at, 121), 11, 1, 'T') + 'Z' AS confirmedAt,
           orders_created AS ordersCreated
    FROM (VALUES (1)) AS result(dummy)
    LEFT JOIN dbo.ImportConfirmations ON import_id = @id AND @status = 'confirmed';
END;
GO
