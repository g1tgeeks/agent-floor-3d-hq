# Prints one JSON line of CPU and graphics card readings every few seconds. Read-only.
# Everything comes from Windows itself, the same sources Task Manager uses.
# hwstats.mjs hands this text to powershell.exe with the parent process id in $parentId.

$source = @'
using System;
using System.Runtime.InteropServices;
public static class Gpu {
  [StructLayout(LayoutKind.Sequential)] struct EnumAdapters { public uint Count; public IntPtr Adapters; }
  [StructLayout(LayoutKind.Sequential)] struct Query { public uint Adapter; public int Type; public IntPtr Data; public uint Size; }
  [DllImport("gdi32.dll")] static extern int D3DKMTEnumAdapters2(ref EnumAdapters e);
  [DllImport("gdi32.dll")] static extern int D3DKMTQueryAdapterInfo(ref Query q);
  const int InfoSize = 20;          // D3DKMT_ADAPTERINFO: handle, LUID, two ints
  const int RegistryInfo = 8;       // the card's name
  const int PerfData = 62;          // temperature and friends
  static uint handle;

  static bool Ask(uint adapter, int type, IntPtr data, int size) {
    var q = new Query { Adapter = adapter, Type = type, Data = data, Size = (uint)size };
    return D3DKMTQueryAdapterInfo(ref q) == 0;
  }
  static void Clear(IntPtr p, int size) { for (int i = 0; i < size; i++) Marshal.WriteByte(p, i, 0); }

  // Picks a discrete card if there is one. Returns "luid|name", or "" if none.
  public static string Find() {
    var e = new EnumAdapters { Count = 16, Adapters = Marshal.AllocHGlobal(InfoSize * 16) };
    if (D3DKMTEnumAdapters2(ref e) != 0) return "";
    string best = "";
    IntPtr data = Marshal.AllocHGlobal(2080);
    for (int i = 0; i < e.Count; i++) {
      IntPtr at = IntPtr.Add(e.Adapters, InfoSize * i);
      uint h = (uint)Marshal.ReadInt32(at, 0);
      Clear(data, 2080);
      if (!Ask(h, RegistryInfo, data, 2080)) continue;
      string name = Marshal.PtrToStringUni(data);
      if (name.Contains("Basic Render")) continue;
      bool discrete = name.Contains(" RX ") || name.Contains("GeForce") || name.Contains(" Arc ");
      if (best != "" && !discrete) continue;
      handle = h;
      best = String.Format("luid_0x{0:X8}_0x{1:X8}|{2}", Marshal.ReadInt32(at, 8), Marshal.ReadInt32(at, 4), name);
      if (discrete) break;
    }
    Marshal.FreeHGlobal(data);
    Marshal.FreeHGlobal(e.Adapters);
    return best;
  }

  // Degrees Celsius, or -1 if the driver does not say.
  public static double Temperature() {
    IntPtr data = Marshal.AllocHGlobal(64);
    Clear(data, 64);
    double result = -1;
    if (Ask(handle, PerfData, data, 64)) {
      int deci = Marshal.ReadInt32(data, 56);
      if (deci > 0) result = deci / 10.0;
    }
    Marshal.FreeHGlobal(data);
    return result;
  }
}
'@

$luid = $null
$name = $null
try {
  Add-Type -TypeDefinition $source
  $found = [Gpu]::Find()
  if ($found) { $luid, $name = $found.Split('|') }
} catch { }

while (Get-Process -Id $parentId -ErrorAction SilentlyContinue) {
  $out = @{ cpu = $null; gpu = $null; gpuTemp = $null; gpuName = $name; cpuTemp = $null }
  try {
    $cpu = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'"
    $out.cpu = [math]::Min(100, [int]$cpu.PercentProcessorUtility)
  } catch { }
  if ($luid) {
    try {
      # As Task Manager does: add up each engine over all programs, then take the busiest engine.
      $engines = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name LIKE '%$luid%'"
      if ($engines) {
        $busiest = $engines | Group-Object { $_.Name -replace '^pid_\d+_', '' } |
          ForEach-Object { ($_.Group | Measure-Object UtilizationPercentage -Sum).Sum } |
          Measure-Object -Maximum
        $out.gpu = [math]::Min(100, [int]$busiest.Maximum)
      }
    } catch { }
    $t = [Gpu]::Temperature()
    if ($t -gt 0) { $out.gpuTemp = [int]$t }
  }
  [Console]::Out.WriteLine((ConvertTo-Json $out -Compress))
  Start-Sleep -Seconds 3
}
