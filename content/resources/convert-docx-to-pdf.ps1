param(
    [Parameter(Mandatory=$true)][string]$InputPath,
    [Parameter(Mandatory=$true)][string]$OutputPath
)
$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $InputPath)) {
    throw "Input file not found: $InputPath"
}

$outDir = Split-Path -Parent $OutputPath
if ($outDir -and (-not (Test-Path -LiteralPath $outDir))) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

$converted = $false
$lastError = $null

function Convert-WithWordCom($progId, $inPath, $outPath) {
    $app = $null
    $doc = $null
    try {
        $app = New-Object -ComObject $progId
    } catch {
        return $false
    }
    try {
        $app.Visible = $false
        $app.DisplayAlerts = 0
        $doc = $app.Documents.Open($inPath, $false, $true)
        if ($null -ne $doc) {
            $doc.ExportAsFixedFormat($outPath, 17) # 17 = wdExportFormatPDF
            $doc.Close($false)
            $doc = $null
            return (Test-Path -LiteralPath $outPath)
        }
    } catch {
        $script:lastError = $_
        return $false
    } finally {
        if ($null -ne $doc) {
            try { $doc.Close($false) } catch {}
        }
        if ($null -ne $app) {
            try { $app.Quit() } catch {}
            try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null } catch {}
        }
    }
    return $false
}

# 1. Try Word.Application
$converted = Convert-WithWordCom "Word.Application" $InputPath $OutputPath

# 2. Try KWPS.Application (Kingsoft WPS Writer)
if (-not $converted) {
    $converted = Convert-WithWordCom "KWPS.Application" $InputPath $OutputPath
}

# 3. Try WPS.Application
if (-not $converted) {
    $converted = Convert-WithWordCom "WPS.Application" $InputPath $OutputPath
}

# 4. Try LibreOffice / OpenOffice
if (-not $converted) {
    $candidates = @(
        "C:\Program Files\LibreOffice\program\soffice.exe",
        "C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        "D:\Program Files\LibreOffice\program\soffice.exe"
    )
    $soffice = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($soffice) {
        try {
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = $soffice
            $psi.Arguments = "--headless --norestore --nologo --convert-to pdf --outdir `"$outDir`" `"$InputPath`""
            $psi.CreateNoWindow = $true
            $psi.UseShellExecute = $false
            $proc = [System.Diagnostics.Process]::Start($psi)
            $proc.WaitForExit(60000)
            $genName = [System.IO.Path]::GetFileNameWithoutExtension($InputPath) + ".pdf"
            $genPath = Join-Path $outDir $genName
            if ((Test-Path -LiteralPath $genPath) -and ($genPath -ne $OutputPath)) {
                [System.IO.File]::Copy($genPath, $OutputPath, $true)
                try { Remove-Item -LiteralPath $genPath -Force -ErrorAction SilentlyContinue } catch {}
            }
            $converted = (Test-Path -LiteralPath $OutputPath)
        } catch {
            $script:lastError = $_
        }
    }
}

if (-not $converted) {
    $msg = "Failed to convert document to PDF."
    if ($lastError) { $msg += " Error: $lastError" }
    throw $msg
}
