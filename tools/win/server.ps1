# Ayubihs Magic 的本地小服务器。作者 YOLOW92。由“启动.bat”叫起来，只用系统自带的 PowerShell 5.1。
# 只监听 127.0.0.1，只读游戏文件夹；不联网、不改系统设置、不要管理员。关掉窗口就停。
#   -Root 游戏文件夹（缺省是旁边的 www）　-Port 先试哪个端口　-NoOpen 不开浏览器
param([string]$Root = '', [int]$Port = 36250, [switch]$NoOpen)
$ErrorActionPreference = 'Stop'
if (-not $Root) { $Root = [IO.Path]::Combine($PSScriptRoot, 'www') }
$Root = [IO.Path]::GetFullPath($Root).TrimEnd('\', '/')
try { $Host.UI.RawUI.WindowTitle = 'Ayubihs Magic' } catch { }
if (-not [IO.File]::Exists([IO.Path]::Combine($Root, 'index.html'))) { Write-Host '没找到游戏文件。请先把整个压缩包解压出来，再双击“启动.bat”。' -ForegroundColor Yellow; exit 2 }

# 一条连接从头管到尾：读请求、回文件，浏览器会接着用同一条连接要下一个
$serve = {
  param($client, [string]$root)
  $mime = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json'; '.txt' = 'text/plain; charset=utf-8'
    '.wasm' = 'application/wasm'; '.glb' = 'model/gltf-binary'; '.ktx2' = 'image/ktx2'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.webp' = 'image/webp'; '.avif' = 'image/avif'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'
    '.opus' = 'audio/ogg'; '.ogg' = 'audio/ogg'; '.mp3' = 'audio/mpeg'; '.wav' = 'audio/wav'; '.woff2' = 'font/woff2'; '.gz' = 'application/gzip' }  # .geo、.bin、.fxz 等其余的都按二进制原样发
  $latin = [Text.Encoding]::GetEncoding(28591); $ord = [StringComparison]::Ordinal; $inv = [Globalization.CultureInfo]::InvariantCulture; $sep = [IO.Path]::DirectorySeparatorChar
  $reason = @{ 200 = 'OK'; 206 = 'Partial Content'; 304 = 'Not Modified'; 400 = 'Bad Request'; 404 = 'Not Found'; 405 = 'Method Not Allowed'; 416 = 'Range Not Satisfiable'; 431 = 'Request Header Fields Too Large' }
  $file = $null
  try {
    $client.NoDelay = $true; $client.ReceiveTimeout = 5000; $net = $client.GetStream()
    $buf = New-Object byte[] 32768; $have = 0; $copy = New-Object byte[] 262144; $keep = $true
    while ($keep) {
      $end = -1
      while ($true) {
        if ($have) { $end = $latin.GetString($buf, 0, $have).IndexOf("`r`n`r`n", $ord) }
        if ($end -ge 0 -or $have -eq $buf.Length) { break }
        $n = $net.Read($buf, $have, $buf.Length - $have); if ($n -le 0) { return }; $have += $n
      }
      $code = 200; $extra = ''; $type = 'text/plain; charset=utf-8'; $from = [long]0; $count = [long]0; $body = $null; $method = ''; $h = @{}
      if ($end -lt 0) { $code = 431 }
      else {
        $lines = $latin.GetString($buf, 0, $end) -split "`r`n"
        $have -= $end + 4; if ($have) { [Buffer]::BlockCopy($buf, $end + 4, $buf, 0, $have) }
        for ($i = 1; $i -lt $lines.Length; $i++) { $c = $lines[$i].IndexOf(':'); if ($c -gt 0) { $h[$lines[$i].Substring(0, $c).Trim().ToLowerInvariant()] = $lines[$i].Substring($c + 1).Trim() } }
        $first = $lines[0].Split(' '); $method = $first[0]
        if ($first.Length -ne 3 -or -not $first[1].StartsWith('/', $ord) -or -not $first[2].StartsWith('HTTP/1.', $ord)) { $code = 400 }
        elseif ($method -cne 'GET' -and $method -cne 'HEAD') { $code = 405; $extra = "Allow: GET, HEAD`r`n" }
        else {
          if ($first[2] -eq 'HTTP/1.0' -or $h['connection'] -eq 'close') { $keep = $false }
          # 网址变成文件路径：先解码再查，带反斜杠、冒号、控制字符、.. 的一律不认，最后再核对没跑出游戏文件夹
          $path = $null
          try {
            $p = [Uri]::UnescapeDataString(($first[1] -split '[?#]', 2)[0]); if ($p.EndsWith('/', $ord)) { $p += 'index.html' }
            if ($p -notmatch '[\\:*?"<>|\x00-\x1f]' -and $p -notmatch '(^|/)[^/]*[. ](/|$)' -and $p -notmatch '//') {
              $q = [IO.Path]::GetFullPath($root + $p.Replace('/', [string]$sep))
              if ($q.StartsWith($root + $sep, [StringComparison]::OrdinalIgnoreCase) -and [IO.File]::Exists($q)) { $path = $q }
            }
          } catch { $path = $null }
          if (-not $path) { $code = 404 }
          else {
            $file = New-Object IO.FileStream $path, ([IO.FileMode]::Open), ([IO.FileAccess]::Read), ([IO.FileShare]::ReadWrite), 65536, ([IO.FileOptions]::SequentialScan)
            $size = $file.Length; $count = $size; $tag = '"' + $size.ToString('x', $inv) + '-' + [IO.File]::GetLastWriteTimeUtc($path).Ticks.ToString('x', $inv) + '"'
            $type = $mime[[IO.Path]::GetExtension($path).ToLowerInvariant()]; if (-not $type) { $type = 'application/octet-stream' }
            $extra = "Accept-Ranges: bytes`r`nETag: $tag`r`nCache-Control: no-cache`r`n"
            if ($h['if-none-match'] -and $h['if-none-match'].Contains($tag)) { $code = 304; $count = 0 }
            elseif ($h['range'] -and $method -ceq 'GET' -and (-not $h['if-range'] -or $h['if-range'] -ceq $tag) -and $h['range'] -match '^bytes=(\d{0,18})-(\d{0,18})$' -and ($Matches[1] -or $Matches[2])) {
              if ($Matches[1]) { $from = [long]$Matches[1]; $to = $size - 1; if ($Matches[2]) { $to = [long]$Matches[2] }; $bad = $Matches[2] -and $to -lt $from }
              else { $from = [Math]::Max([long]0, $size - [long]$Matches[2]); $to = $size - 1; $bad = $false; if ([long]$Matches[2] -eq 0) { $from = $size } }
              if (-not $bad) {  # 首尾写反的按没写处理，整份发
                if ($from -ge $size) { $code = 416; $extra += "Content-Range: bytes */$size`r`n"; $count = 0 }
                else { $to = [Math]::Min($to, $size - 1); $code = 206; $count = $to - $from + 1; $extra += "Content-Range: bytes $from-$to/$size`r`n" }
              } else { $from = [long]0 }
            }
          }
        }
      }
      if ($code -ge 400 -and $code -ne 416) { $body = $latin.GetBytes("$code $($reason[$code])"); $count = $body.Length }
      if ($code -eq 400 -or $code -eq 405 -or $code -eq 431) { $keep = $false }
      $conn = 'close'; if ($keep) { $conn = 'keep-alive' }
      $length = "Content-Length: $count`r`nContent-Type: $type`r`n"; if ($code -eq 304) { $length = '' }
      $date = [DateTime]::UtcNow.ToString('r', $inv)
      # 后三行让浏览器放开共享内存，多核才用得上
      $head = $latin.GetBytes("HTTP/1.1 $code $($reason[$code])`r`nDate: $date`r`n$length${extra}Connection: $conn`r`nX-Content-Type-Options: nosniff`r`nCross-Origin-Opener-Policy: same-origin`r`nCross-Origin-Embedder-Policy: require-corp`r`nCross-Origin-Resource-Policy: same-origin`r`n`r`n")
      $net.Write($head, 0, $head.Length)
      if ($method -cne 'HEAD') {
        if ($body) { $net.Write($body, 0, $body.Length) }
        elseif ($file -and $count) {
          if ($from) { [void]$file.Seek($from, [IO.SeekOrigin]::Begin) }
          while ($count -gt 0) { $n = $file.Read($copy, 0, [int][Math]::Min([long]$copy.Length, $count)); if ($n -le 0) { return }; $net.Write($copy, 0, $n); $count -= $n }
        }
      }
      if ($file) { $file.Dispose(); $file = $null }
    }
  } catch { }  # 浏览器中途断开、闲置超时，都是平常事
  finally { if ($file) { $file.Dispose() }; $client.Close() }
}

# 端口：先用固定的（浏览器按网址记设置，换了端口设置就从头来），被占就往后找，都不行让系统挑一个
$listener = $null
foreach ($n in @($Port..($Port + 9)) + @(28250..28254) + @(18250..18254) + 0) {
  $l = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), $n  # 不要设独占：设了的话，关掉马上再开，旧连接没散尽就会被迫换端口
  try { $l.Start(256); $listener = $l; break } catch { try { $l.Stop() } catch { } }
}
if (-not $listener) { Write-Host '没能在本机开出端口，可能被安全软件拦住了。' -ForegroundColor Yellow; exit 3 }
$url = "http://127.0.0.1:$($listener.LocalEndpoint.Port)/"

$pool = [RunspaceFactory]::CreateRunspacePool(1, 64); $pool.Open(); $jobs = New-Object Collections.ArrayList
try {
  Write-Host ''; Write-Host '  Ayubihs Magic    作者 YOLOW92' -ForegroundColor Cyan; Write-Host ''
  Write-Host "  游戏地址：$url"
  Write-Host '  浏览器没自己打开，就把上面的地址粘到新版 Chrome 或 Edge 里。'
  Write-Host '  玩的时候别关这个窗口，关掉就停。'; Write-Host ''
  if (-not $NoOpen) { try { Start-Process $url } catch { Write-Host '  没能自动打开浏览器，请手动粘地址。' -ForegroundColor Yellow } }
  while ($true) {
    $wait = $listener.AcceptTcpClientAsync()
    try { while (-not $wait.Wait(500)) { } } catch { Start-Sleep -Milliseconds 50; continue }  # 半秒醒一次，Ctrl+C 才停得下来；对方还没接上就断了，接着等下一个
    $ps = [PowerShell]::Create(); $ps.RunspacePool = $pool; [void]$ps.AddScript($serve).AddArgument($wait.Result).AddArgument($Root)
    [void]$jobs.Add(@{ ps = $ps; run = $ps.BeginInvoke() })
    for ($i = $jobs.Count - 1; $i -ge 0; $i--) { if ($jobs[$i].run.IsCompleted) { $jobs[$i].ps.Dispose(); $jobs.RemoveAt($i) } }
  }
} finally { $listener.Stop() }
