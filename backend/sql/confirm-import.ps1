. (Join-Path $PSScriptRoot 'sql-connection.ps1')
$importId = [guid]([Console]::In.ReadToEnd() | ConvertFrom-Json)

try {
    $connection.Open()
    $command = $connection.CreateCommand()
    $command.CommandType = [System.Data.CommandType]::StoredProcedure
    $command.CommandText = 'dbo.ConfirmImport'
    $command.CommandTimeout = 12
    $command.Parameters.Add('@id', [System.Data.SqlDbType]::UniqueIdentifier).Value = $importId
    $reader = $command.ExecuteReader()
    try {
        if (-not $reader.Read()) { throw 'Confirmation did not return a result.' }
        $result = @{ status = $reader.GetString(0) }
        if ($result.status -eq 'confirmed') {
            $result.receipt = @{
                importId = $reader.GetString(1)
                confirmedAt = $reader.GetString(2)
                ordersCreated = $reader.GetInt32(3)
            }
        }
        ConvertTo-Json -InputObject $result -Compress
    } finally {
        $reader.Dispose()
        $command.Dispose()
    }
} finally {
    $connection.Dispose()
}
