<#
    PROVING THAT THE CYCLE IS ACTUALLY TOLD WHAT THE RUNNER MEANS TO TELL IT.

    For days it was not. The old launch line did not quote, so Windows PowerShell joined the prompt's
    words into the child's command line as 105 separate arguments and claude kept only the head: every
    firing of this task lost the prompt's tail. The rules the box depends on - a money decision means
    stop, nothing lands on its own author's verdict, write one line per cycle - never reached a single
    cycle. The cycles that did good work did it from MEMORY.md and the owner's files. That is luck,
    and luck is not a channel.

    Nothing about the loop's behaviour makes this visible from outside: a cycle told one word looks
    exactly like a cycle told everything. So it is a verdict here.

    IT COMPARES THE WHOLE PROMPT, BYTE FOR BYTE, and that is the second version of this file. The
    first checked two of the prompt's six sentences with -like probes, and an independent review
    planted the N+1th way of losing it - deleting "nothing lands on its own author's verdict" from
    the runner's prompt - and the proof still said PASS. A completeness claim is a measurement, so
    the check is now equality against the prompt text parsed out of THE REPOSITORY'S OWN
    run-cycle.ps1: no sentence can go missing without reddening, and the prompt cannot drift between
    the runner and its proof. The same review killed this file's previous hash-equality claim as a
    tautology - it compared a copy with the source it had just been copied from, and could never fail.

      pass  the runner's own bytes  -> -p alone on the command line, the WHOLE prompt on stdin, and
                                      the child's exit code logged
      P1    the prompt back on the command line
      P2    the child's stdin fed an empty file
      P3    the handle touch removed
      P4    the prompt file written EMPTY -> the runner must REFUSE with exit 4, log no delivery, and
            launch no child. This is also the plant that covers the round-trip assert itself: gut the
            assert and P4 reddens. The review found that assert untested AND broken - Get-Content -Raw
            returns null for a zero-byte file, so the Trim() that followed threw past the if, the
            refusal FAILED OPEN, and the next line claimed a delivery that had never happened.

    Each plant asserts its own edit landed before any result is believed - a plant that did not
    change the file has proved nothing.

    KNOWN LIMIT, stated rather than discovered later: the stand-in child captures stdin with
    findstr /n, which mangles lines past roughly 8 KB and numbers each line separately. The prompt is
    one line of 614 characters. If it grows past that, this file reddens for a reason that has nothing
    to do with the runner - fix the child, not the runner.
#>
$here   = Split-Path -Parent $MyInvocation.MyCommand.Path
$runner = Join-Path $here "run-cycle.ps1"
$queueScript = Join-Path $here "queue-has-next.ps1"
# A TEMP DIRECTORY THAT EXISTS ON BOTH PLATFORMS, and CI run 45623449463 is why.
#
# This read `$env:TEMP`, which Windows PowerShell sets and PowerShell on Linux does NOT. On the
# ubuntu-24.04 runner it is null, so `Join-Path` refused with "Cannot bind argument to parameter
# 'Path' because it is null" and the gate exited 1 - a gate that could not run, reported as a
# failure of the thing it was meant to check.
#
# It had never shown because this step had never RUN: Test or Build failed ahead of it in every
# earlier CI run, so it was skipped. Third time this week that a step reached for the first time
# found a fault older than the migration.
#
# [System.IO.Path]::GetTempPath() is the .NET call and it answers on both platforms.
$root = Join-Path ([System.IO.Path]::GetTempPath()) ("cycle-prompt-proof-" + [guid]::NewGuid().ToString("N"))

# The prompt as THE REPOSITORY's runner defines it. Parsed, not transcribed.
$runnerText = [IO.File]::ReadAllText($runner)
$m = [regex]::Match($runnerText, "(?s)\x24prompt = @'\r?\n(.*?)\r?\n'@")
if (-not $m.Success) {
    Write-Output "cycle-prompt proof: FAIL (the prompt here-string was not found in run-cycle.ps1 - this file cannot judge)"
    exit 1
}
$PROMPT = $m.Groups[1].Value

# AND THE CONTENT, NOT ONLY THE CHANNEL. Equality against the runner's own text proves the channel
# delivers whatever the runner says - but it is satisfied just as happily by a prompt that has lost a
# rule, because deleting a sentence shrinks both sides of the comparison. That is the review's N+1
# plant (it deleted "nothing lands on its own author's verdict" and the old file still said PASS), and
# whole-prompt equality alone does NOT catch it. So the rules the box actually rests on are named here
# and checked for. A cycle that is never told the authorship rule lands its own gate fix on its own
# review; a cycle never told the money rule approves a payment. These are not optional sentences.
$REQUIRED = @(
    "docs/owner/FROM-OWNER.md",
    "docs/owner/QUEUE.md",
    "carry on from the first item that says next",
    "Never auto-approve anything",
    "a money decision, something that cannot be undone, or a gate failure means stop",
    "nothing lands on its own author's verdict",
    "Write one line per cycle",
    "If the queue has no item marked next, end the loop"
)
$missing = @($REQUIRED | Where-Object { $PROMPT -notlike ("*" + $_ + "*") })
if ($missing.Count -gt 0) {
    foreach ($x in $missing) { Write-Output ("  WRONG the runner's prompt no longer carries: " + $x) }
    Write-Output ""
    Write-Output ("cycle-prompt proof: FAIL (" + $missing.Count + " of " + $REQUIRED.Count +
        " load-bearing rules are MISSING FROM THE PROMPT ITSELF - the channel is not the problem, the briefing is)")
    exit 1
}

function New-Case([string] $name, [scriptblock] $plant) {
    $dir = Join-Path $root $name
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $fake = Join-Path $dir "repo\docs\owner"
    New-Item -ItemType Directory -Path $fake -Force | Out-Null
    Set-Content -LiteralPath (Join-Path $fake "QUEUE.md") -Encoding utf8 -Value @"
| # | item | status | the ruling |
|---|---|---|---|
| A | a live thing | next, small | so the runner reaches the step being proved |
<!-- LIVE-QUEUE-ENDS-HERE -->
"@

    Copy-Item -LiteralPath $queueScript -Destination (Join-Path $dir "queue-has-next.ps1")
    $copy = Join-Path $dir "run-cycle.ps1"
    Copy-Item -LiteralPath $runner -Destination $copy
    Set-Content -LiteralPath (Join-Path $dir "empty-stdin.txt") -Value "" -NoNewline

    Set-Content -LiteralPath (Join-Path $dir "child.cmd") -Encoding ascii -Value @"
@echo off
echo %*> "%~dp0child-args.txt"
findstr /n "^" > "%~dp0child-stdin.txt"
exit /b 7
"@

    $planted = $true
    if ($null -ne $plant) {
        $before = (Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash
        & $plant $copy
        $planted = ((Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash -ne $before)
    }

    # Continue, NOT Stop: a refusing runner writes to stderr, and a native command's stderr raises
    # NativeCommandError. Under Stop this prover aborted with no case lines and no FAIL summary - the
    # two channels disagreeing, against the house rule that a verdict is proved both ways.
    $ErrorActionPreference = "Continue"
    & powershell -NoProfile -ExecutionPolicy Bypass -File $copy `
        -Repo (Join-Path $dir "repo") -TaskName "prover-touches-no-task" `
        -ClaudeExe (Join-Path $dir "child.cmd") *> (Join-Path $dir "runner-out.txt")
    $runnerExit = $LASTEXITCODE

    $read = {
        param($f)
        $x = Join-Path $dir $f
        if (Test-Path -LiteralPath $x) { [IO.File]::ReadAllText($x) } else { $null }
    }
    $argsText = & $read "child-args.txt"
    $stdin    = & $read "child-stdin.txt"
    $logText  = & $read "cycles.log"
    if ($null -eq $logText) { $logText = "" }

    # findstr /n prefixes "1:" and adds a trailing newline. Strip exactly those, then compare whole.
    $delivered = $null
    if ($null -ne $stdin) { $delivered = ($stdin -replace "^1:", "") -replace "\r?\n$", "" }
    $argsShown = "<never launched>"
    if ($null -ne $argsText) { $argsShown = $argsText.Trim() }

    [pscustomobject]@{
        name = $name; planted = $planted; launched = ($null -ne $argsText)
        args = $argsShown; delivered = $delivered; log = $logText; exit = $runnerExit
    }
}

function Test-Case($r, $want) {
    if ($want -eq "refused") {
        return @{
            "no child was launched"       = (-not $r.launched)
            "no delivery line was logged" = (-not ($r.log -like "*handed over on stdin*"))
            "it said why it refused"      = ($r.log -like "*REFUSING*")
            "the runner exited 4"         = ($r.exit -eq 4)
        }
    }
    return @{
        "only -p on the command line"  = ($r.args -eq "-p")
        "the WHOLE prompt arrived"     = ($null -ne $r.delivered -and $r.delivered -eq $PROMPT)
        "the child's exit code logged" = ($r.log -like "*the cycle exited 7*")
    }
}

$ONLY_P   = '-ArgumentList @("-p") -NoNewWindow -PassThru'
$BOTH     = '-ArgumentList @("-p", $prompt) -NoNewWindow -PassThru'
$STDIN_PF = '-RedirectStandardInput $promptFile'
$STDIN_MT = '-RedirectStandardInput (Join-Path $here "empty-stdin.txt")'
$HANDLE   = '$null = $p.Handle'
$WRITE_OK = '[IO.File]::WriteAllText($promptFile, $prompt, (New-Object System.Text.UTF8Encoding $false))'
$WRITE_MT = '[IO.File]::WriteAllText($promptFile, "", (New-Object System.Text.UTF8Encoding $false))'

function Swap($f, $from, $to) {
    $s = [IO.File]::ReadAllText($f)
    [IO.File]::WriteAllText($f, $s.Replace($from, $to))
}

$cases = @(
    @{ label = "pass: the runner's own bytes";            n = "pass"; want = "delivered"; plant = $null },
    @{ label = "P1: the prompt back on the command line"; n = "p1"; want = "lost";    plant = { param($f) Swap $f $ONLY_P   $BOTH } },
    @{ label = "P2: the child's stdin fed an empty file"; n = "p2"; want = "lost";    plant = { param($f) Swap $f $STDIN_PF $STDIN_MT } },
    @{ label = "P3: the handle touch removed";            n = "p3"; want = "lost";    plant = { param($f) Swap $f $HANDLE   ("# " + $HANDLE) } },
    @{ label = "P4: the prompt file written empty";       n = "p4"; want = "refused"; plant = { param($f) Swap $f $WRITE_OK $WRITE_MT } }
)

$fail = 0
foreach ($c in $cases) {
    $r = New-Case $c.n $c.plant
    if (-not $r.planted) {
        $fail += 1
        Write-Output ("  WRONG {0,-42} -> the edit DID NOT LAND; this case proves nothing" -f $c.label)
        continue
    }
    $checks = Test-Case $r $c.want
    $allGreen = -not ($checks.Values -contains $false)
    $wantGreen = ($c.want -ne "lost")
    if ($allGreen -eq $wantGreen) {
        if ($wantGreen) { $detail = "all " + $checks.Count + " checks green" }
        else { $detail = "reddened: " + (($checks.GetEnumerator() | Where-Object { -not $_.Value } | ForEach-Object { $_.Key }) -join "; ") }
        Write-Output ("  ok    {0,-42} -> {1}" -f $c.label, $detail)
    } else {
        $fail += 1
        Write-Output ("  WRONG {0,-42} -> wanted all-green={1}, got {2}" -f $c.label, $wantGreen, $allGreen)
        foreach ($k in $checks.Keys) { Write-Output ("          {0,-32} {1}" -f $k, $checks[$k]) }
        Write-Output ("          runner exit: " + $r.exit + "   args: <" + $r.args + ">")
        if ($null -eq $r.delivered) { Write-Output "          delivered <nothing>" }
        else { Write-Output ("          delivered " + $r.delivered.Length + " of " + $PROMPT.Length + " chars") }
    }
}

Write-Output ""
Write-Output ("scratch: " + $root)
if ($fail -gt 0) {
    Write-Output "cycle-prompt proof: FAIL ($fail of $($cases.Count) cases wrong - THE CYCLE'S BRIEFING CANNOT BE TRUSTED)"
    exit 1
}
Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
Write-Output "cycle-prompt proof: PASS ($($cases.Count) cases; the prompt reaches the cycle WHOLE - equality against the runner's own text, not a sample of sentences - four ways of losing it are caught, and an unwritable prompt is refused rather than shipped empty)"
exit 0
