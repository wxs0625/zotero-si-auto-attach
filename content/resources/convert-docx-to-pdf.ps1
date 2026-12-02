param(
    [Parameter(Mandatory=$true)][string]$InputPath,
    [Parameter(Mandatory=$true)][string]$OutputPath
)
$ErrorActionPreference = 'Stop'

$word = $null
$converted = $false
try {
    try {
        $word = New-Object -ComObject Word.Application
    } catch {
        try {
            $word = New-Object -ComObject KWPS.Application
        } catch {
            $word = $null
        }
    }
    if ($null -ne $word) {
        $word.Visible = $false
        $word.DisplayAlerts = 0
        $doc = $word.Documents.Open($InputPath, $false, $true)
        $doc.ExportAsFixedFormat($OutputPath, 17)
        $doc.Close($false)
        $converted = $true
    }
} finally {
    if ($null -ne $word) {
        try { $word.Quit() } catch {}
    }
}

if (-not $converted) {
    $candidates = @(
        "C:\Program Files\LibreOffice\program\soffice.exe",
        "C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        "D:\Program Files\LibreOffice\program\soffice.exe"
    )
    $soffice = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($soffice) {
        $outDir = Split-Path -Parent $OutputPath
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $soffice
        $psi.Arguments = "--headless --norestore --nologo --convert-to pdf --outdir `"$outDir`" `"$InputPath`""
        $psi.CreateNoWindow = $true
        $psi.UseShellExecute = $false
        $proc = [System.Diagnostics.Process]::Start($psi)
        $proc.WaitForExit()
        $genName = [System.IO.Path]::GetFileNameWithoutExtension($InputPath) + ".pdf"
        $genPath = Join-Path $outDir $genName
        if ((Test-Path -LiteralPath $genPath) -and ($genPath -ne $OutputPath)) {
            [System.IO.File]::Copy($genPath, $OutputPath, $true)
        }
    } else {
        throw "No Word, WPS, or LibreOffice found on this computer."
    }
}
