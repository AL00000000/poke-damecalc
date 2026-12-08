# ダメ計を直したあとに、開いている「ダメージ計算」の窓を閉じて開き直す（本人の指示・2026-12-08「アップデートしたら毎回」）
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class W {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P f, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
}
"@
$n = 0
[W]::EnumWindows({ param($h, $l)
  $sb = New-Object System.Text.StringBuilder 256
  [void][W]::GetWindowText($h, $sb, 256)
  if ([W]::IsWindowVisible($h) -and $sb.ToString() -eq ([string][char]0x30C0 + [char]0x30E1 + [char]0x30FC + [char]0x30B8 + [char]0x8A08 + [char]0x7B97)) { [void][W]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero); $script:n++ }
  $true }, [IntPtr]::Zero) | Out-Null
"closed $n"
Start-Sleep -Seconds 1
& "C:\Users\yt\poke-damecalc\open.ps1"
