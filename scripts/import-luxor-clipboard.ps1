$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskSecretsDir = Join-Path $taskRoot '.secrets'
$taskSecretPath = Join-Path $taskSecretsDir 'luxor.dpapi'
$taskEnvPath = Join-Path $taskRoot '.env.local'
$taskPointer = [IntPtr]::Zero
try {
    $taskClipboard = Get-Clipboard -Raw
    $taskKeys = @([regex]::Matches($taskClipboard, '(?:lx_|tk_)[A-Za-z0-9._-]{16,}') | ForEach-Object { $_.Value } | Select-Object -Unique)
    if ($taskKeys.Count -ne 1) { throw 'Clipboard must contain exactly one Luxor key. Nothing was saved.' }
    $taskKey = $taskKeys[0]
    if (Test-Path -LiteralPath $taskSecretPath) { throw 'An encrypted Luxor key already exists. Explicit rotation is required.' }
    if ((Test-Path -LiteralPath $taskSecretsDir) -and ((Get-Item -LiteralPath $taskSecretsDir).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Secret directory must not be a link.' }
    New-Item -ItemType Directory -Path $taskSecretsDir -Force | Out-Null
    $taskAccount = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    & icacls.exe $taskSecretsDir /inheritance:r /grant:r "${taskAccount}:(OI)(CI)F" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restrict secret directory access.' }
    $taskSecure = ConvertTo-SecureString -String $taskKey -AsPlainText -Force
    [IO.File]::WriteAllText($taskSecretPath, (ConvertFrom-SecureString -SecureString $taskSecure), [Text.Encoding]::ASCII)
    & icacls.exe $taskSecretPath /inheritance:r /grant:r "${taskAccount}:F" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restrict secret file access.' }
    $taskRoundTrip = ConvertTo-SecureString -String ([IO.File]::ReadAllText($taskSecretPath))
    $taskPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskRoundTrip)
    if ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPointer) -cne $taskKey) { throw 'Encrypted key verification failed.' }
    $taskEnv = if (Test-Path -LiteralPath $taskEnvPath) { [IO.File]::ReadAllText($taskEnvPath) } else { '' }
    $taskEnv = [regex]::Replace($taskEnv, '(?m)^LUXOR_API_KEY(?:_DPAPI_FILE)?=.*(?:\r?\n|$)', '')
    $taskEnv = $taskEnv.TrimEnd() + "`nLUXOR_API_KEY_DPAPI_FILE=.secrets/luxor.dpapi`n"
    [IO.File]::WriteAllText($taskEnvPath, $taskEnv.TrimStart(), [Text.UTF8Encoding]::new($false))
    [pscustomobject]@{ encrypted=$true; round_trip_verified=$true; plaintext_file_written=$false; provider='Windows DPAPI CurrentUser' } | ConvertTo-Json -Compress
} finally {
    if ($taskPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPointer) }
    $taskKey=$null; $taskKeys=$null; $taskClipboard=$null; $taskSecure=$null; $taskRoundTrip=$null
}
