. (Join-Path $PSScriptRoot 'sql-connection.ps1')
$codesJson = [Console]::In.ReadToEnd()
try {
    $connection.Open()
    $command = $connection.CreateCommand()
    $command.CommandTimeout = 10
    $command.CommandText = @'
SELECT product.product_code
FROM dbo.Products AS product
WHERE EXISTS (
    SELECT 1
    FROM OPENJSON(@codes) AS uploaded
    WHERE uploaded.[value] COLLATE Latin1_General_100_BIN2 = product.product_code
);
'@
    $command.Parameters.Add('@codes', [System.Data.SqlDbType]::NVarChar, -1).Value = $codesJson
    $foundCodes = [System.Collections.Generic.List[string]]::new()
    $reader = $command.ExecuteReader()
    try {
        while ($reader.Read()) { $foundCodes.Add($reader.GetString(0)) }
    } finally {
        $reader.Dispose()
        $command.Dispose()
    }
    ConvertTo-Json -InputObject ($foundCodes.ToArray()) -Compress
} finally {
    $connection.Dispose()
}
