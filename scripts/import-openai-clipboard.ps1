$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskSecretsDir = Join-Path $taskRoot '.secrets'
$taskSecretPath = Join-Path $taskSecretsDir 'openai.dpapi'
$taskEnvPath = Join-Path $taskRoot '.env.local'
$taskPointer = [IntPtr]::Zero
try {
    $taskClipboard = Get-Clipboard -Raw
    $taskMatches = [regex]::Matches($taskClipboard, 'sk-(?:proj-)?[A-Za-z0-9_-]{20,}')
    $taskKeys = @($taskMatches | ForEach-Object { $_.Value } | Select-Object -Unique)
    if ($taskKeys.Count -ne 1) { throw 'Clipboard must contain exactly one OpenAI key. Nothing was saved.' }
    $taskKey = $taskKeys[0]
    if (Test-Path -LiteralPath $taskSecretPath) { throw 'An encrypted key already exists. Explicit rotation is required.' }
    if ((Test-Path -LiteralPath $taskSecretsDir) -and ((Get-Item -LiteralPath $taskSecretsDir).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Secret directory must not be a link.' }
    $taskSecure = ConvertTo-SecureString -String $taskKey -AsPlainText -Force
    $taskEncrypted = ConvertFrom-SecureString -SecureString $taskSecure
    New-Item -ItemType Directory -Path $taskSecretsDir -Force | Out-Null
    $taskAccount = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    & icacls.exe $taskSecretsDir /inheritance:r /grant:r "${taskAccount}:(OI)(CI)F" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restrict secret directory access.' }
    [IO.File]::WriteAllText($taskSecretPath, $taskEncrypted, [Text.Encoding]::ASCII)
    & icacls.exe $taskSecretPath /inheritance:r /grant:r "${taskAccount}:F" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restrict secret file access.' }
    $taskRoundTrip = ConvertTo-SecureString -String ([IO.File]::ReadAllText($taskSecretPath))
    $taskPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskRoundTrip)
    if ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPointer) -cne $taskKey) { throw 'Encrypted key verification failed.' }
    $taskEnv = if (Test-Path -LiteralPath $taskEnvPath) { [IO.File]::ReadAllText($taskEnvPath) } else { '' }
    $taskEnv = [regex]::Replace($taskEnv, '(?m)^OPENAI_API_KEY(?:_DPAPI_FILE)?=.*(?:\r?\n|$)', '')
    $taskEnv = [regex]::Replace($taskEnv, '(?m)^OPENAI_MODEL=.*(?:\r?\n|$)', '')
    $taskEnv = $taskEnv.TrimEnd() + "`nOPENAI_API_KEY_DPAPI_FILE=.secrets/openai.dpapi`nOPENAI_MODEL=gpt-6-luna`n"
    [IO.File]::WriteAllText($taskEnvPath, $taskEnv.TrimStart(), [Text.UTF8Encoding]::new($false))
    [pscustomobject]@{ encrypted=$true; round_trip_verified=$true; plaintext_file_written=$false; provider='Windows DPAPI CurrentUser' } | ConvertTo-Json -Compress
} finally {
    if ($taskPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPointer) }
    $taskKey = $null
    $taskKeys = $null
    $taskMatches = $null
    $taskClipboard = $null
    $taskSecure = $null
    $taskRoundTrip = $null
}
