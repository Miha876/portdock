# PortDock CLI for Windows. Run alongside the matching version of the desktop app.
$ErrorActionPreference = 'Stop'
if ($args.Count -eq 0 -or $args[0] -eq 'help') {
    Write-Output 'portdock.ps1 list | ports | start|stop|restart|logs NAME | stack start|stop NAME | stop-all'
    return
}
$exe = Join-Path $PSScriptRoot 'portdock.exe'
if (!(Test-Path -LiteralPath $exe)) { $exe = Join-Path $env:LOCALAPPDATA 'PortDock\portdock.exe' }
$dir = Join-Path $env:APPDATA 'dev.portdock.app\cli'
[void][IO.Directory]::CreateDirectory($dir)
$token = [Guid]::NewGuid().ToString()
$reply = Join-Path $dir $token
$params = @('--minimized','--pd-cli',$token)
foreach ($value in $args) {
    if ($value -match '["\r\n]' -or $value.EndsWith('\')) { throw 'Use an ID for this name' }
    $params += ('"' + $value + '"')
}
[IO.File]::WriteAllText("$reply.request", "")
Start-Process -FilePath $exe -ArgumentList $params -WindowStyle Hidden
$deadline = [DateTime]::UtcNow.AddMinutes(5)
while (!(Test-Path -LiteralPath $reply)) {
    if ([DateTime]::UtcNow -gt $deadline) { Remove-Item -LiteralPath "$reply.request" -ErrorAction SilentlyContinue; throw 'No response from PortDock 1.0' }
    Start-Sleep -Milliseconds 100
}
$result = [IO.File]::ReadAllText($reply)
Remove-Item -LiteralPath $reply
if ($result.StartsWith('ERROR: ')) { throw $result }
Write-Output $result
