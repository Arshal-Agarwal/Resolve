$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
& (Join-Path $PSScriptRoot 'stop.ps1')
if (-not $?) { throw 'Could not stop the active Resolve orchestrator safely.' }
& (Join-Path $PSScriptRoot 'start.ps1')
