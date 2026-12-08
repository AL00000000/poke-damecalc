# ダメージ計算（対戦外）を Chrome の --app 窓で開く。サーバー不要（index.html を直接開く）。
# ポケログのボタン（pokelog://open/damecalc）から呼ぶ。
$page = "file:///C:/Users/yt/poke-damecalc/docs/index.html"
$browser = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
             "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
             "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
             "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe") |
           Where-Object { Test-Path $_ } | Select-Object -First 1
Start-Process -FilePath $browser -ArgumentList "--app=$page", "--window-size=1100,950"
