import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import type { ActiveWindowInfo, MediaTrack } from '../types.js';
import type { PlatformBridge, VolumeInfo } from './types.js';

const PS_HELPER_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class OpenLoupeWin32 {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    public static void SendMediaKey(byte vk) {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
    }

    public static string[] GetActiveWindowInfo() {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return new string[] { "", "", "0" };
        StringBuilder sb = new StringBuilder(512);
        GetWindowText(hwnd, sb, 512);
        uint pid = 0;
        GetWindowThreadProcessId(hwnd, out pid);
        string procName = "";
        try {
            procName = Process.GetProcessById((int)pid).ProcessName;
        } catch {}
        return new string[] { procName, sb.ToString(), pid.ToString() };
    }

    public static bool FocusMatchingProcess(string query) {
        if (string.IsNullOrEmpty(query)) return false;
        string q = query.ToLowerInvariant();
        foreach (var proc in Process.GetProcesses()) {
            try {
                if (proc.MainWindowHandle == IntPtr.Zero) continue;
                string name = proc.ProcessName.ToLowerInvariant();
                string title = (proc.MainWindowTitle ?? "").ToLowerInvariant();
                if (name.Contains(q) || title.Contains(q)) {
                    ShowWindow(proc.MainWindowHandle, 9);
                    SetForegroundWindow(proc.MainWindowHandle);
                    return true;
                }
            } catch {}
        }
        return false;
    }

    // Core Audio COM Interop for Master Volume
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumeratorComObject {}

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator {
        int NotImpl1();
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice {
        [PreserveSig]
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume {
        int RegisterControlChangeNotify(IntPtr pNotify);
        int UnregisterControlChangeNotify(IntPtr pNotify);
        int GetChannelCount(out int pnChannelCount);
        int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
        int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
        int GetMasterVolumeLevel(out float pfLevelDB);
        int GetMasterVolumeLevelScalar(out float pfLevel);
        int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
        int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
        int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
        int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
        int GetMute(out bool pbMute);
    }

    private static IAudioEndpointVolume GetEndpointVolume() {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice device;
        enumerator.GetDefaultAudioEndpoint(0, 1, out device);
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object o;
        device.Activate(ref iid, 23, IntPtr.Zero, out o);
        return (IAudioEndpointVolume)o;
    }

    public static int GetVolumePercent() {
        try {
            var ep = GetEndpointVolume();
            float scalar;
            ep.GetMasterVolumeLevelScalar(out scalar);
            return (int)Math.Round(scalar * 100.0f);
        } catch { return 50; }
    }

    public static bool GetMuted() {
        try {
            var ep = GetEndpointVolume();
            bool muted;
            ep.GetMute(out muted);
            return muted;
        } catch { return false; }
    }

    public static void SetVolumePercent(int percent) {
        try {
            int clamped = Math.Max(0, Math.Min(100, percent));
            var ep = GetEndpointVolume();
            ep.SetMasterVolumeLevelScalar(clamped / 100.0f, Guid.Empty);
        } catch {}
    }

    public static bool ToggleMute() {
        try {
            var ep = GetEndpointVolume();
            bool muted;
            ep.GetMute(out muted);
            ep.SetMute(!muted, Guid.Empty);
            return !muted;
        } catch { return false; }
    }
}
"@

# Load WinRT SMTC types for zero-config Spotify / media now-playing + album artwork
$script:SmtcReady = $false
$script:SmtcManager = $null
$script:LastTrackKey = ""
$script:CachedArtwork = ""

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
    $null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]

    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
    })[0]

    function Await-WinRT($WinRtTask, $ResultType) {
        $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
        $netTask.Wait(2000) | Out-Null
        if ($netTask.IsCompleted -and -not $netTask.IsFaulted) {
            return $netTask.Result
        }
        return $null
    }

    $script:SmtcManager = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    if ($null -ne $script:SmtcManager) {
        $script:SmtcReady = $true
    }
} catch {
    $script:SmtcReady = $false
}

function Get-BestSession() {
    if (-not $script:SmtcReady -or $null -eq $script:SmtcManager) { return $null }
    try {
        $sessions = $script:SmtcManager.GetSessions()
        $current = $script:SmtcManager.GetCurrentSession()
        # Prefer Spotify if present and playing, else current session, else any Spotify session
        if ($null -ne $sessions) {
            foreach ($s in $sessions) {
                $appId = [string]$s.SourceAppUserModelId
                $pb = $s.GetPlaybackInfo()
                if ($appId -match 'spotify' -and $pb.PlaybackStatus.ToString() -eq 'Playing') {
                    return $s
                }
            }
        }
        if ($null -ne $current) { return $current }
        if ($null -ne $sessions -and $sessions.Count -gt 0) { return $sessions[0] }
    } catch {}
    return $null
}

function Read-SmtcState() {
    $session = Get-BestSession
    if ($null -eq $session) {
        return @{
            hasMedia = $false
            isPlaying = $false
            title = ""
            artist = ""
            album = ""
            sourceApp = ""
            positionMs = 0
            durationMs = 0
            artworkKey = ""
            artworkBase64 = ""
        }
    }
    try {
        $props = Await-WinRT ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        $pb = $session.GetPlaybackInfo()
        $tl = $session.GetTimelineProperties()
        $title = if ($props -and $props.Title) { [string]$props.Title } else { "" }
        $artist = if ($props -and $props.Artist) { [string]$props.Artist } else { "" }
        $album = if ($props -and $props.AlbumTitle) { [string]$props.AlbumTitle } else { "" }
        $appId = [string]$session.SourceAppUserModelId
        $isPlaying = ($pb -and $pb.PlaybackStatus.ToString() -eq 'Playing')
        $posMs = if ($tl) { [int64]$tl.Position.TotalMilliseconds } else { 0 }
        $durMs = if ($tl) { [int64]$tl.EndTime.TotalMilliseconds } else { 0 }
        $trackKey = "$title|$artist|$album"
        $artToSend = ""

        if ($trackKey -ne $script:LastTrackKey) {
            $script:LastTrackKey = $trackKey
            $script:CachedArtwork = ""
            if ($props -and $null -ne $props.Thumbnail) {
                try {
                    $stream = Await-WinRT ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
                    if ($null -ne $stream -and $stream.Size -gt 0 -and $stream.Size -lt 2097152) {
                        $size = [uint32]$stream.Size
                        $reader = [Windows.Storage.Streams.DataReader]::new($stream.GetInputStreamAt(0))
                        $null = Await-WinRT ($reader.LoadAsync($size)) ([uint32])
                        $bytes = New-Object byte[] $size
                        $reader.ReadBytes($bytes)
                        $mime = if ($stream.ContentType) { $stream.ContentType } else { "image/jpeg" }
                        $script:CachedArtwork = "data:$mime;base64," + [Convert]::ToBase64String($bytes)
                        $artToSend = $script:CachedArtwork
                        $reader.Dispose()
                        $stream.Dispose()
                    }
                } catch {}
            }
        }

        return @{
            hasMedia = ($title.Length -gt 0)
            isPlaying = $isPlaying
            title = $title
            artist = $artist
            album = $album
            sourceApp = $appId
            positionMs = $posMs
            durationMs = $durMs
            artworkKey = $trackKey
            artworkBase64 = $artToSend
        }
    } catch {
        return @{ hasMedia = $false }
    }
}

function Emit-State() {
    $win = [OpenLoupeWin32]::GetActiveWindowInfo()
    $vol = [OpenLoupeWin32]::GetVolumePercent()
    $muted = [OpenLoupeWin32]::GetMuted()
    $media = Read-SmtcState
    $payload = @{
        type = "state"
        window = @{
            appName = $win[0]
            title = $win[1]
            pid = [int]$win[2]
        }
        volume = $vol
        muted = $muted
        media = $media
    }
    [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress -Depth 4))
    [Console]::Out.Flush()
}

# Read commands on stdin synchronously via line-by-line loop with periodic poll
[Console]::Out.WriteLine('{"type":"ready"}')
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $cmd = $line.Trim()
    if ($cmd -eq "poll") {
        Emit-State
    } elseif ($cmd -eq "playpause") {
        $s = Get-BestSession
        if ($null -ne $s) {
            try { $null = Await-WinRT ($s.TryTogglePlayPauseAsync()) ([bool]) } catch { [OpenLoupeWin32]::SendMediaKey(0xB3) }
        } else {
            [OpenLoupeWin32]::SendMediaKey(0xB3)
        }
        Emit-State
    } elseif ($cmd -eq "next") {
        $s = Get-BestSession
        if ($null -ne $s) {
            try { $null = Await-WinRT ($s.TrySkipNextAsync()) ([bool]) } catch { [OpenLoupeWin32]::SendMediaKey(0xB0) }
        } else {
            [OpenLoupeWin32]::SendMediaKey(0xB0)
        }
        Start-Sleep -Milliseconds 120
        Emit-State
    } elseif ($cmd -eq "prev") {
        $s = Get-BestSession
        if ($null -ne $s) {
            try { $null = Await-WinRT ($s.TrySkipPreviousAsync()) ([bool]) } catch { [OpenLoupeWin32]::SendMediaKey(0xB1) }
        } else {
            [OpenLoupeWin32]::SendMediaKey(0xB1)
        }
        Start-Sleep -Milliseconds 120
        Emit-State
    } elseif ($cmd.StartsWith("setvol:")) {
        $val = [int]($cmd.Substring(7))
        [OpenLoupeWin32]::SetVolumePercent($val)
        Emit-State
    } elseif ($cmd -eq "togglemute") {
        $null = [OpenLoupeWin32]::ToggleMute()
        Emit-State
    } elseif ($cmd.StartsWith("focus:")) {
        $q = $cmd.Substring(6)
        $null = [OpenLoupeWin32]::FocusMatchingProcess($q)
    } elseif ($cmd -eq "quit") {
        break
    }
}
`;

export class WindowsPlatformBridge implements PlatformBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private scriptPath = path.join(os.tmpdir(), 'open-loupedeck-win-bridge.ps1');
  private ready = false;
  private activeWindow: ActiveWindowInfo = {
    appName: '',
    title: '',
    pid: 0,
    updatedAt: Date.now(),
  };
  private volume: VolumeInfo = { volume: 50, muted: false };
  private media: MediaTrack = {
    isPlaying: false,
    title: '',
    artist: '',
    album: '',
    source: 'none',
    positionMs: 0,
    durationMs: 0,
    updatedAt: Date.now(),
  };
  private cachedArtworkKey = '';
  private cachedArtworkDataUrl: string | undefined;

  public async start(): Promise<void> {
    fs.writeFileSync(this.scriptPath, PS_HELPER_SCRIPT, 'utf8');

    this.proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    );

    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const msg = JSON.parse(trimmed);
        if (msg.type === 'ready') {
          this.ready = true;
          this.sendCmd('poll');
        } else if (msg.type === 'state') {
          this.handleState(msg);
        }
      } catch {
        // ignore non-json noise
      }
    });

    this.proc.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) console.warn('[win-bridge]', text);
    });

    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
    });

    this.pollTimer = setInterval(() => {
      if (this.ready) this.sendCmd('poll');
    }, 900);
  }

  private handleState(msg: any): void {
    const now = Date.now();
    if (msg.window) {
      this.activeWindow = {
        appName: msg.window.appName || '',
        title: msg.window.title || '',
        pid: Number(msg.window.pid) || 0,
        updatedAt: now,
      };
    }
    if (typeof msg.volume === 'number') {
      this.volume = {
        volume: Math.max(0, Math.min(100, msg.volume)),
        muted: Boolean(msg.muted),
      };
    }
    if (msg.media) {
      if (msg.media.hasMedia) {
        if (msg.media.artworkKey && msg.media.artworkKey !== this.cachedArtworkKey) {
          this.cachedArtworkKey = msg.media.artworkKey;
          this.cachedArtworkDataUrl = msg.media.artworkBase64 || undefined;
        } else if (msg.media.artworkBase64) {
          this.cachedArtworkDataUrl = msg.media.artworkBase64;
        }
        this.media = {
          isPlaying: Boolean(msg.media.isPlaying),
          title: msg.media.title || '',
          artist: msg.media.artist || '',
          album: msg.media.album || '',
          source: 'smtc',
          sourceApp: msg.media.sourceApp || '',
          positionMs: Number(msg.media.positionMs) || 0,
          durationMs: Number(msg.media.durationMs) || 0,
          artworkDataUrl: this.cachedArtworkDataUrl,
          artworkHash: this.cachedArtworkKey,
          volume: this.volume.volume,
          updatedAt: now,
        };
      } else {
        this.media = {
          isPlaying: false,
          title: '',
          artist: '',
          album: '',
          source: 'none',
          positionMs: 0,
          durationMs: 0,
          updatedAt: now,
        };
      }
    }
  }

  private sendCmd(cmd: string): void {
    if (this.proc && !this.proc.killed && this.proc.stdin.writable) {
      this.proc.stdin.write(cmd + '\n');
    }
  }

  public getActiveWindow(): ActiveWindowInfo {
    return this.activeWindow;
  }

  public getMedia(): MediaTrack {
    return this.media;
  }

  public getVolume(): VolumeInfo {
    return this.volume;
  }

  public async setVolume(percent: number): Promise<VolumeInfo> {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.volume = { ...this.volume, volume: clamped };
    this.sendCmd(`setvol:${clamped}`);
    return this.volume;
  }

  public async stepVolume(delta: number): Promise<VolumeInfo> {
    return this.setVolume(this.volume.volume + delta);
  }

  public async toggleMute(): Promise<VolumeInfo> {
    this.volume = { ...this.volume, muted: !this.volume.muted };
    this.sendCmd('togglemute');
    return this.volume;
  }

  public async mediaPlayPause(): Promise<void> {
    this.sendCmd('playpause');
  }

  public async mediaNext(): Promise<void> {
    this.sendCmd('next');
  }

  public async mediaPrevious(): Promise<void> {
    this.sendCmd('prev');
  }

  public async focusApp(appNameOrTitle: string): Promise<boolean> {
    this.sendCmd(`focus:${appNameOrTitle}`);
    return true;
  }

  public async stop(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.sendCmd('quit');
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
  }
}
