# Sample the desktop and its WebView2 children. User servers are excluded.
param([ValidateRange(5,600)][int]$Seconds=30, [string]$Scenario='idle')
$ErrorActionPreference='Stop'
function Get-PortDockSample {
    $rows=Get-CimInstance Win32_Process -Filter "Name='portdock.exe' OR Name='msedgewebview2.exe'"
    $ids=@($rows | Where-Object Name -eq 'portdock.exe' | ForEach-Object ProcessId)
    if (!$ids.Count) { throw 'Start PortDock first' }
    do {
        $count=$ids.Count
        $ids+=@($rows | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object ProcessId)
    } while ($count -ne $ids.Count)
    $proc=Get-Process -Id $ids -ErrorAction SilentlyContinue
    [pscustomobject]@{Time=[DateTime]::UtcNow; CPU=($proc|Measure-Object CPU -Sum).Sum; MB=($proc|Measure-Object WorkingSet64 -Sum).Sum/1MB; Count=$proc.Count}
}
$a=Get-PortDockSample
Start-Sleep -Seconds $Seconds
$b=Get-PortDockSample
if ($b.Count -ne $a.Count -or $b.CPU -lt $a.CPU) { throw 'Process set changed. Repeat after startup.' }
[pscustomobject]@{Scenario=$Scenario;Processes=$b.Count; CPUPercent=[Math]::Round(($b.CPU-$a.CPU)*100/($b.Time-$a.Time).TotalSeconds/[Environment]::ProcessorCount,3); EndWorkingSetMiB=[Math]::Round($b.MB,1)}
