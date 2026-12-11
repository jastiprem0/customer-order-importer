$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$settings = [System.Data.SqlClient.SqlConnectionStringBuilder]::new()
$settings['Data Source'] = if ($env:SQL_SERVER) { $env:SQL_SERVER } else { 'lpc:localhost' }
$settings['Initial Catalog'] = if ($env:SQL_DATABASE) { $env:SQL_DATABASE } else { 'CustomerOrderImporter' }
$settings['Integrated Security'] = $true
$settings['Connect Timeout'] = 5
$settings['Encrypt'] = $true
$settings['TrustServerCertificate'] = $env:SQL_TRUST_SERVER_CERTIFICATE -eq 'true'

$connection = [System.Data.SqlClient.SqlConnection]::new($settings.ConnectionString)
