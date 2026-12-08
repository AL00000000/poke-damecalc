# ダメージ計算（対戦外）を Chrome の --app 窓で開く。サーバー不要（index.html を直接開く）。
# ポケログのボタン（pokelog://open/damecalc）から呼ぶ。
# 左右に配分パネルを出すには幅が要るので、開いたら最大化する（Chrome は --app 窓の前回の大きさを覚えていて
# --start-maximized を無視するため、窓を探して ShowWindow で最大化する）
$page = "file:///C:/Users/yt/poke-damecalc/docs/index.html"
$browser = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
             "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
             "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
             "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe") |
           Where-Object { Test-Path $_ } | Select-Object -First 1
Start-Process -FilePath $browser -ArgumentList "--app=$page", "--start-maximized"

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class DcWin {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P f, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool a);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
}
"@
$title = "ダメージ計算"
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 250
    $script:found = $false
    [DcWin]::EnumWindows({ param($h, $l)
        $sb = New-Object System.Text.StringBuilder 256
        [void][DcWin]::GetWindowText($h, $sb, 256)
        if ([DcWin]::IsWindowVisible($h) -and $sb.ToString() -eq $title) { [void][DcWin]::ShowWindow($h, 3); $script:found = $true }
        $true }, [IntPtr]::Zero) | Out-Null
    if ($script:found) { break }
}
# 見つけた直後に Chrome が前回の大きさへ戻すことがあるので、少し待ってもう一度最大化する
Start-Sleep -Milliseconds 1200
[DcWin]::EnumWindows({ param($h, $l)
    $sb = New-Object System.Text.StringBuilder 256
    [void][DcWin]::GetWindowText($h, $sb, 256)
    if ([DcWin]::IsWindowVisible($h) -and $sb.ToString() -eq $title) {
        [void][DcWin]::ShowWindow($h, 3)
        # 開き直したときに他の窓の後ろに隠れないよう、いちばん前に出す（本人の指摘・2026-12-08「開き直してくれていたのをやってほしい」）
        # Windows は裏のプロセスからの前面化を拒むことがあるので、Alt を一瞬押してから前に出す
        [DcWin]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [DcWin]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
        [void][DcWin]::SetForegroundWindow($h); [DcWin]::SwitchToThisWindow($h, $true)
    }
    $true }, [IntPtr]::Zero) | Out-Null
