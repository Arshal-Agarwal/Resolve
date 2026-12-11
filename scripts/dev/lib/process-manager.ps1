$processManagerType = 'ResolveDev.ProcessManager'
if (-not ($processManagerType -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;

namespace ResolveDev {
    public sealed class ManagedProcess {
        public Process Process { get; set; }
        public string StartedUtc { get; set; }
    }

    public static class ProcessManager {
        const uint JobObjectExtendedLimitInformation = 9;
        const uint KillOnJobClose = 0x00002000;

        [StructLayout(LayoutKind.Sequential)] struct BasicLimitInformation {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }
        [StructLayout(LayoutKind.Sequential)] struct IoCounters {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }
        [StructLayout(LayoutKind.Sequential)] struct ExtendedLimitInformation {
            public BasicLimitInformation BasicLimitInformation;
            public IoCounters IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool SetInformationJobObject(IntPtr job, uint infoClass, ref ExtendedLimitInformation info, uint length);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern IntPtr OpenProcess(uint access, bool inheritHandle, int processId);
        [DllImport("kernel32.dll", SetLastError=true)]
        static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);

        static readonly object LogLock = new object();
        static readonly List<string> SensitiveValues = new List<string>();
        static ConsoleCancelEventHandler CancelHandler;
        static volatile bool CancelRequested;
        static void AppendLine(string path, string line) {
            if (String.IsNullOrEmpty(line)) return;
            lock (LogLock) {
                foreach (string value in SensitiveValues) {
                    if (!String.IsNullOrEmpty(value)) line = line.Replace(value, "[REDACTED]");
                }
            }
            lock (LogLock) File.AppendAllText(path, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff ") + line + Environment.NewLine, new UTF8Encoding(false));
        }

        public static void RegisterSensitiveValues(string[] values) {
            if (values == null) return;
            lock (LogLock) foreach (string value in values) if (!String.IsNullOrEmpty(value) && !SensitiveValues.Contains(value)) SensitiveValues.Add(value);
        }

        public static void RegisterConsoleCancelHandler() {
            CancelRequested = false;
            if (CancelHandler == null) CancelHandler = (sender, args) => { args.Cancel = true; CancelRequested = true; };
            Console.CancelKeyPress -= CancelHandler;
            Console.CancelKeyPress += CancelHandler;
        }

        public static bool IsCancelRequested() { return CancelRequested; }

        public static void UnregisterConsoleCancelHandler() {
            if (CancelHandler != null) Console.CancelKeyPress -= CancelHandler;
        }

        public static IntPtr CreateKillOnCloseJob(string name) {
            IntPtr job = CreateJobObject(IntPtr.Zero, name);
            if (job == IntPtr.Zero) throw new InvalidOperationException("CreateJobObject failed: " + Marshal.GetLastWin32Error());
            ExtendedLimitInformation info = new ExtendedLimitInformation();
            info.BasicLimitInformation.LimitFlags = KillOnJobClose;
            if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref info, (uint)Marshal.SizeOf(typeof(ExtendedLimitInformation)))) {
                int error = Marshal.GetLastWin32Error(); CloseHandle(job);
                throw new InvalidOperationException("Could not configure process cleanup job: " + error);
            }
            return job;
        }

        public static ManagedProcess Start(IntPtr job, string launcher, string workingDirectory, string stdoutPath, string stderrPath) {
            ProcessStartInfo start = new ProcessStartInfo();
            start.FileName = Environment.GetEnvironmentVariable("ComSpec");
            if (String.IsNullOrEmpty(start.FileName)) start.FileName = "cmd.exe";
            start.Arguments = "/d /s /c \"\"" + launcher + "\"\"";
            start.WorkingDirectory = workingDirectory;
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.RedirectStandardOutput = true;
            start.RedirectStandardError = true;
            Process process = new Process();
            process.StartInfo = start;
            process.OutputDataReceived += (sender, args) => AppendLine(stdoutPath, args.Data);
            process.ErrorDataReceived += (sender, args) => AppendLine(stderrPath, args.Data);
            if (!process.Start()) throw new InvalidOperationException("Could not start command wrapper.");
            try {
                if (!AssignProcessToJobObject(job, process.Handle)) throw new InvalidOperationException("AssignProcessToJobObject failed: " + Marshal.GetLastWin32Error());
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                return new ManagedProcess { Process = process, StartedUtc = process.StartTime.ToUniversalTime().ToString("o") };
            } catch {
                try { process.Kill(); } catch { }
                throw;
            }
        }

        public static void CloseJob(IntPtr job) {
            if (job != IntPtr.Zero) CloseHandle(job);
        }

        public static bool IsInJob(int processId, IntPtr job) {
            IntPtr process = OpenProcess(0x1000, false, processId);
            if (process == IntPtr.Zero) throw new InvalidOperationException("OpenProcess failed: " + Marshal.GetLastWin32Error());
            try {
                bool result;
                if (!IsProcessInJob(process, job, out result)) throw new InvalidOperationException("IsProcessInJob failed: " + Marshal.GetLastWin32Error());
                return result;
            } finally { CloseHandle(process); }
        }
    }
}
'@
}

function New-ResolveDevJob {
    $name = 'ResolveDev-' + [Guid]::NewGuid().ToString('N')
    return [ResolveDev.ProcessManager]::CreateKillOnCloseJob($name)
}

function Start-ResolveDevProcess {
    param(
        [Parameter(Mandatory)]$Job,
        [Parameter(Mandatory)][string]$Id,
        [Parameter(Mandatory)][string]$Command,
        [Parameter(Mandatory)][string]$WorkingDirectory,
        [Parameter(Mandatory)][string]$LogsDirectory,
        [hashtable]$Environment = @{},
        [string[]]$SensitiveValues = @()
    )
    $serviceLogDirectory = Join-Path $LogsDirectory $Id
    if (-not (Test-Path -LiteralPath $serviceLogDirectory -PathType Container)) {
        New-Item -ItemType Directory -Path $serviceLogDirectory -Force | Out-Null
    }
    $launcher = Join-Path $serviceLogDirectory 'launch.cmd'
    $outLog = Join-Path $serviceLogDirectory 'stdout.log'
    $errLog = Join-Path $serviceLogDirectory 'stderr.log'
    $lines = @('@echo off', 'timeout /t 1 /nobreak >nul', "cd /d `"$WorkingDirectory`"")
    foreach ($key in $Environment.Keys) { $lines += "set `"$key=$($Environment[$key])`"" }
    $lines += $Command
    [IO.File]::WriteAllLines($launcher, $lines, [Text.Encoding]::ASCII)
    [ResolveDev.ProcessManager]::RegisterSensitiveValues($SensitiveValues)
    $managed = [ResolveDev.ProcessManager]::Start($Job, $launcher, $WorkingDirectory, $outLog, $errLog)
    return [pscustomobject]@{
        pid = $managed.Process.Id
        startedUtc = $managed.StartedUtc
        command = $Command
        stdoutLog = $outLog
        stderrLog = $errLog
        process = $managed.Process
    }
}

$script:ResolveDevProcessSnapshot = $null
$script:ResolveDevProcessSnapshotUtc = [DateTime]::MinValue

function Get-ResolveDevProcessTree {
    param([Parameter(Mandatory)][int]$ProcessId)
    if (-not $script:ResolveDevProcessSnapshot -or ([DateTime]::UtcNow - $script:ResolveDevProcessSnapshotUtc).TotalSeconds -ge 2) {
        $snapshot = @{}
        try {
            foreach ($process in Get-CimInstance Win32_Process -ErrorAction Stop) {
                $snapshot[[int]$process.ProcessId] = [pscustomobject]@{
                    pid = [int]$process.ProcessId
                    parentPid = [int]$process.ParentProcessId
                    name = [string]$process.Name
                    path = [string]$process.ExecutablePath
                }
            }
        } catch { }
        $script:ResolveDevProcessSnapshot = $snapshot
        $script:ResolveDevProcessSnapshotUtc = [DateTime]::UtcNow
    }
    $tree = [Collections.Generic.List[object]]::new()
    $visited = [Collections.Generic.HashSet[int]]::new()
    $currentId = $ProcessId
    while ($currentId -gt 0 -and $visited.Add($currentId)) {
        $process = $script:ResolveDevProcessSnapshot[$currentId]
        if (-not $process) { break }
        $tree.Add($process)
        $currentId = [int]$process.parentPid
    }
    return @($tree)
}

function Get-ResolveDevOwnedListener {
    param([Parameter(Mandatory)]$Item)
    if ($Item.owner -ne 'orchestrator') { return $null }
    try {
        $listenerIds = @(Get-NetTCPConnection -State Listen -LocalPort ([int]$Item.port) -ErrorAction Stop |
            Select-Object -ExpandProperty OwningProcess -Unique)
    } catch { return $null }
    foreach ($listenerId in $listenerIds) {
        $tree = @(Get-ResolveDevProcessTree -ProcessId ([int]$listenerId))
        if (@($tree | Where-Object { $_.pid -eq [int]$Item.pid }).Count -gt 0) {
            return $tree[0]
        }
    }
    return $null
}

function Close-ResolveDevJob {
    param([IntPtr]$Job)
    [ResolveDev.ProcessManager]::CloseJob($Job)
}

function Invoke-ResolveDevTaskKill {
    param([Parameter(Mandatory)][int]$ProcessId, [switch]$Force)
    $arguments = @('/PID', [string]$ProcessId, '/T')
    if ($Force) { $arguments += '/F' }
    $output = @()
    $exitCode = 1
    $previousErrorActionPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = @(& taskkill.exe @arguments 2>&1 | ForEach-Object { [string]$_ })
        $exitCode = $LASTEXITCODE
    } catch {
        $output += $_.Exception.Message
        if ($null -ne $LASTEXITCODE) { $exitCode = $LASTEXITCODE }
    } finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    return [pscustomobject]@{ ExitCode = $exitCode; Output = @($output) }
}

function Stop-ResolveDevOwnedProcesses {
    param([array]$Items, [IntPtr]$Job, [int]$GraceSeconds = 5, [switch]$KeepJob)
    foreach ($item in @($Items | Where-Object { $_.owner -eq 'orchestrator' } | Sort-Object -Property { $_.order } -Descending)) {
        if (Test-ResolveDevProcess -ProcessId ([int]$item.pid) -StartedUtc $item.startedUtc) {
            Write-Host "Stopping $($item.name) (PID $($item.pid))..."
            # First ask Windows to close the owned process tree without /F.
            $null = Invoke-ResolveDevTaskKill -ProcessId ([int]$item.pid)
            $deadline = [DateTime]::UtcNow.AddSeconds($GraceSeconds)
            while ([DateTime]::UtcNow -lt $deadline -and (Test-ResolveDevProcess -ProcessId ([int]$item.pid) -StartedUtc $item.startedUtc)) { Start-Sleep -Milliseconds 250 }
            if (Test-ResolveDevProcess -ProcessId ([int]$item.pid) -StartedUtc $item.startedUtc) {
                # The job handle is the final safety net for any descendants.
                $killResult = Invoke-ResolveDevTaskKill -ProcessId ([int]$item.pid) -Force
                if ($killResult.ExitCode -ne 0) {
                    Write-Warning "Could not force-stop $($item.name) process tree (exit $($killResult.ExitCode)): $(@($killResult.Output) -join ' | ')"
                }
            }
        }
    }
    if (-not $KeepJob -and $Job -ne [IntPtr]::Zero) { Close-ResolveDevJob -Job $Job }
}
