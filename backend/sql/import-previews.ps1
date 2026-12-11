param([Parameter(Mandatory)][ValidateSet('Save', 'Get')][string] $Operation)

. (Join-Path $PSScriptRoot 'sql-connection.ps1')
$payload = [Console]::In.ReadToEnd()

try {
    $connection.Open()
    $command = $connection.CreateCommand()
    $command.CommandTimeout = 10

    if ($Operation -eq 'Save') {
        $command.Parameters.Add('@preview', [System.Data.SqlDbType]::NVarChar, -1).Value = $payload
        $command.CommandText = @'
SET XACT_ABORT ON;
BEGIN TRY
    BEGIN TRANSACTION;

    INSERT INTO dbo.ImportBatches (
        import_id, filename, size_in_bytes, total_rows, ready_rows, rows_needing_correction
    )
    SELECT import_id, filename, size_in_bytes, total_rows, ready_rows, rows_needing_correction
    FROM OPENJSON(@preview) WITH (
        import_id uniqueidentifier '$.importId',
        filename nvarchar(max),
        size_in_bytes int '$.sizeInBytes',
        total_rows int '$.totalRows',
        ready_rows int '$.readyRows',
        rows_needing_correction int '$.rowsNeedingCorrection'
    );

    INSERT INTO dbo.ImportRows (import_id, row_number, order_id, product_code, quantity, validation_errors)
    SELECT CONVERT(uniqueidentifier, JSON_VALUE(@preview, '$.importId')),
           row_number, order_id, product_code, quantity, validation_errors
    FROM OPENJSON(@preview, '$.rows') WITH (
        row_number int '$.row',
        order_id nvarchar(max) '$.orderId',
        product_code nvarchar(max) '$.productCode',
        quantity nvarchar(max),
        validation_errors nvarchar(max) '$.errors' AS JSON
    );

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
'@
        [void] $command.ExecuteNonQuery()
        'null'
    } else {
        $command.Parameters.Add('@id', [System.Data.SqlDbType]::UniqueIdentifier).Value = [guid]($payload | ConvertFrom-Json)
        $command.CommandText = @'
SELECT (
    SELECT LOWER(CONVERT(char(36), batch.import_id)) AS importId,
           batch.filename AS filename,
           batch.size_in_bytes AS sizeInBytes,
           batch.total_rows AS totalRows,
           batch.ready_rows AS readyRows,
           batch.rows_needing_correction AS rowsNeedingCorrection,
           JSON_QUERY((
               SELECT saved.row_number AS [row], JSON_VALUE(error.value, '$.field') AS field,
                      JSON_VALUE(error.value, '$.reason') AS reason
               FROM dbo.ImportRows AS saved
               CROSS APPLY OPENJSON(saved.validation_errors) AS error
               WHERE saved.import_id = batch.import_id
               ORDER BY saved.row_number, CONVERT(int, error.[key])
               FOR JSON PATH
           )) AS rowErrors
    FROM dbo.ImportBatches AS batch
    WHERE batch.import_id = @id
    FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
);
'@
        $result = $command.ExecuteScalar()
        if ($null -eq $result -or $result -is [DBNull]) { 'null' } else { $result }
    }
} finally {
    $connection.Dispose()
}
