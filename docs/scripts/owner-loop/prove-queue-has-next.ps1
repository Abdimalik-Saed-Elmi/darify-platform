<#
    PROVING RULE 1 BOTH WAYS, AND THE THIRD WAY TOO.

    The loop's rule 1 is "it re-invokes only while an item says next, and an empty queue ends it". As a
    sentence in a document that was my behaviour; as the first step of a scheduled task it is a verdict,
    and a verdict nobody has planted against is a guess.

    Three answers, three fixtures:
      0  something is next                      -> the task runs a cycle
      3  nothing above the marker is next       -> the task ends, even though old rows below say next
      2  the marker is gone                     -> the task STOPS AND SAYS SO, and does not report 3

    The third case is the one worth the file. "I cannot tell live work from the record" and "the work is
    finished" are different answers, and a loop that confuses them either runs for ever or stops silently
    on the night something is actually waiting.
#>
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $here "queue-has-next.ps1"
$tmp = Join-Path $env:TEMP ("queue-proof-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null

$header = "| # | item | status | the ruling |`n|---|---|---|---|`n"
$marker = "<!-- LIVE-QUEUE-ENDS-HERE -->`n"
$history = $header + "| 9 | an old item | next | from a round that finished weeks ago |`n"

$cases = @(
    @{ name = "something is next";                       want = 0; body = $header + "| A | a thing | next, small | ... |`n" + $marker + $history },
    @{ name = "nothing live is next, history still says it"; want = 3; body = $header + "| A | a thing | **LANDED** abc1234 | ... |`n" + $marker + $history },
    @{ name = "the marker is gone";                      want = 2; body = $header + "| A | a thing | **LANDED** abc1234 | ... |`n" + $history },
    @{ name = "the queue file does not exist";           want = 2; body = $null }
)

$fail = 0
foreach ($c in $cases) {
    $path = Join-Path $tmp ("q-" + [guid]::NewGuid().ToString("N") + ".md")
    if ($null -ne $c.body) { Set-Content -LiteralPath $path -Value $c.body -Encoding utf8 }
    $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $script -QueuePath $path 2>&1
    $got = $LASTEXITCODE
    if ($got -eq $c.want) {
        Write-Output ("  ok    {0,-48} -> exit {1}" -f $c.name, $got)
    } else {
        $fail += 1
        Write-Output ("  WRONG {0,-48} -> exit {1}, wanted {2}" -f $c.name, $got, $c.want)
        Write-Output ("          " + ($out -join " / "))
    }
}
Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue

Write-Output ""
if ($fail -gt 0) {
    Write-Output "queue-has-next proof: FAIL ($fail of $($cases.Count) cases wrong - RULE 1 CANNOT BE TRUSTED)"
    exit 1
}
Write-Output "queue-has-next proof: PASS ($($cases.Count) cases; next, nothing-next and cannot-tell are three different answers)"
exit 0
