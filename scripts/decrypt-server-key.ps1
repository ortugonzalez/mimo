param([Parameter(Mandatory=$true)][string]$EncryptedFile)
$ErrorActionPreference = 'Stop'
$taskPointer = [IntPtr]::Zero
try {
    Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop
    $taskCiphertext = [IO.File]::ReadAllText($EncryptedFile).Trim()
    $taskSecure = ConvertTo-SecureString -String $taskCiphertext
    $taskPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskSecure)
    # Only the private stdout pipe of the server loader receives this value.
    [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPointer))
} catch {
    [Console]::Error.WriteLine('DPAPI decryption failed: ' + $_.Exception.GetType().Name + ' / ' + $_.FullyQualifiedErrorId)
    exit 1
} finally {
    if ($taskPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPointer) }
}
