<#
    ONE CYCLE OF THE OWNER'S LOOP, for a scheduled task to call.  (his item J, 20:15 section 7)

    RULE 7 FIRST, BECAUSE IT IS THE ONE THAT MATTERS AND THE ONE THAT WILL BE FORGOTTEN:

        THIS IS NOT CONTINUITY. It is a timer that re-asks a question.

    Every firing starts a session that knows nothing. It re-reads docs/owner/FROM-OWNER.md and
    docs/owner/QUEUE.md from scratch - that is why those two files have to be true, and it is the whole
    of what "durable" buys. His warning, kept here in his words: "the day someone reads it as 'the work
    continues' is the day we lose a night to a process that was politely doing nothing."

    What a reboot actually costs, which is the thing session-scoped could not survive: nothing in flight
    is resumed. A half-written branch stays half-written; a subagent mid-build is gone. The next cycle
    reads the queue and starts something, and if the queue is wrong it starts the wrong thing. KEEPING
    THE QUEUE TRUE IS NOT HOUSEKEEPING, IT IS THE LOOP'S ONLY MEMORY.

    THE OFF SWITCH, IN ONE STEP (rule 6):

        Disable-ScheduledTask -TaskName "sukaan-owner-loop"

    That is enough. It takes effect before the next firing, needs no argument but the name, and leaves
    the task's definition in place so it can be turned back on with Enable-ScheduledTask. There is
    nothing to remember and nothing to undo.
#>
[CmdletBinding()]
param(
    [string] $Repo,
    [string] $TaskName = "sukaan-owner-loop",
    [switch] $WhatIfOnly,
    # Only so prove-cycle-prompt.ps1 can drive THIS file rather than a copy of it: the prover points
    # this at a child that records what it was handed. Nothing else ever sets it.
    [string] $ClaudeExe = "claude"
)

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($Repo)) { $Repo = (Resolve-Path (Join-Path $here "..\..")).Path }

$log = Join-Path $here "cycles.log"
function Say([string] $m) {
    $line = ("{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m)
    Add-Content -LiteralPath $log -Value $line -Encoding utf8
    Write-Output $line
}

# RULE 1, as a verdict rather than as my behaviour. Three answers and they are not interchangeable.
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here "queue-has-next.ps1") `
    -QueuePath (Join-Path $Repo "docs\owner\QUEUE.md") | ForEach-Object { Say $_ }
$queue = $LASTEXITCODE

if ($queue -eq 3) {
    # An empty queue ends it (rule 1). The task disables ITSELF rather than waking for ever, because a
    # loop whose stopping condition is never acted on is the same as a loop with no stopping condition.
    Say "nothing is next: disabling $TaskName. Enable-ScheduledTask turns it back on."
    if (-not $WhatIfOnly) {
        try { Disable-ScheduledTask -TaskName $TaskName -ErrorAction Stop | Out-Null }
        catch { Say ("could not disable the task - do it by hand: Disable-ScheduledTask -TaskName " + $TaskName) }
    }
    exit 0
}

if ($queue -ne 0) {
    # 2 is "I cannot tell". It is NOT "finished", so the task is left enabled and the reason is logged:
    # stopping on a bad read would be silent on the one night something was actually waiting.
    Say "the queue could not be read. Doing nothing this cycle, leaving the task enabled, and saying so."
    exit 2
}

if ($WhatIfOnly) { Say "WhatIf: would start one cycle here and stop."; exit 0 }

# The prompt is the same words the session-scoped loop used, so the two cannot drift apart.
$prompt = @'
Read docs/owner/FROM-OWNER.md, then docs/owner/QUEUE.md, and carry on from the first item that says next. Do not wait, do not ask whether the queue is still right, do not re-plan. Never auto-approve anything on the "still ask me" list: a money decision, something that cannot be undone, or a gate failure means stop, write the question into docs/owner/TO-OWNER.md, and end the loop. Every gate runs exactly as it runs now, and nothing lands on its own author's verdict. Write one line per cycle into TO-OWNER.md: the time, the item, what landed, which gates ran. If the queue has no item marked next, end the loop.
'@

# THE PROMPT GOES OVER STDIN, NOT ON THE COMMAND LINE, and the reason is a defect that ran for days.
# -ArgumentList @("-p", $prompt) does NOT quote: Windows PowerShell joins the array with spaces, so the
# child's command line became `-p Read docs/owner/FROM-OWNER.md, then ...` - 105 arguments - and
# `claude` kept only the head. EVERY CYCLE SINCE THIS TASK WAS REGISTERED LOST THE PROMPT'S TAIL: all
# six launches in cycles.log. Never the rules about money, never "nothing lands on its own author's
# verdict", never "write one line per cycle". The cycles that did good work did it from MEMORY.md and
# the owner's files, which is luck, not design. Proved both ways by prove-cycle-prompt.ps1, and end to
# end against the real CLI. stdin has no quoting question, survives quotes and newlines, and is not
# capped at the command line's 8191 characters.
#
# A FILE PER CYCLE, not one fixed name. Cycles overlap on this machine ("two sessions, one machine",
# and the 23 Nov 18:19 cycle never logged its exit), and a shared name meant the second cycle's write
# failed on the first child's open handle, non-terminating, leaving the assert to compare a STALE file
# and the record to say the wrong thing about what this cycle was told. The name carries the time and
# the PID, so every cycle's briefing stays answerable, not just the most recent.
$promptFile = Join-Path $here ("cycle-prompt-" + (Get-Date -Format "yyyyMMdd-HHmmss") + "-" + $PID + ".txt")
# BOM-less UTF-8 on purpose: Set-Content -Encoding utf8 on 5.1 writes EF BB BF, which reached the child
# while Get-Content -Raw decoded it away - so the old assert could not see what it was shipping.
[IO.File]::WriteAllText($promptFile, $prompt, (New-Object System.Text.UTF8Encoding $false))

# ASSERT THE HANDOVER LANDED BEFORE BELIEVING IT, AND COMPARE BYTE FOR BYTE. A cycle told one word
# looks exactly like a cycle told everything - that is precisely why the original went unseen - so
# refuse rather than brief a cycle wrongly. Read with ReadAllText, NOT Get-Content -Raw: on 5.1 the
# latter returns $null for a zero-byte file, and the $null.Trim() that followed threw past the `if`,
# so the refusal FAILED OPEN and the next line claimed a delivery that had not happened. That is the
# shape of the very bug this change exists to kill, and an independent review found it here.
$written = $null
try { $written = [IO.File]::ReadAllText($promptFile) } catch { $written = $null }
if ([string]::IsNullOrEmpty($written) -or $written -ne $prompt) {
    $got = 0
    if ($null -ne $written) { $got = $written.Length }
    Say ("THE PROMPT DID NOT SURVIVE being written to " + $promptFile + " (" + $got + " of " +
         $prompt.Length + " chars match). REFUSING: a mis-briefed cycle is worse than no cycle. " +
         "If the file is locked rather than short, another cycle is still running.")
    exit 4
}

Say ("starting one cycle in " + $Repo + " - the full prompt, " + $prompt.Length +
     " chars, verified byte for byte and handed over on stdin from " + $promptFile)
Push-Location $Repo
try {
    # ONE HOUR, AND THE BOX IS HIS: "if it runs over, stop, write the line, and go back to the queue."
    # Start-Process failure is NON-TERMINATING: without -ErrorAction Stop, $p stays $null, both calls
    # below throw to a stderr the scheduler discards, neither log branch runs, and the script exits 0 -
    # a failed launch indistinguishable from a clean cycle. That is a candidate for the 18:19 cycle
    # that logged no exit line at all.
    $p = $null
    try {
        $p = Start-Process -FilePath $ClaudeExe -ArgumentList @("-p") -NoNewWindow -PassThru `
                -RedirectStandardInput $promptFile -ErrorAction Stop
    } catch {
        Say ("COULD NOT LAUNCH " + $ClaudeExe + " - no cycle ran: " + $_.Exception.Message)
        exit 5
    }
    if ($null -eq $p) { Say ("COULD NOT LAUNCH " + $ClaudeExe + " - no cycle ran, and no reason given."); exit 5 }
    # Caching the handle once is what keeps $p.ExitCode readable after WaitForExit(ms). Without it the
    # property is empty, which is why every "the cycle exited" line in cycles.log before 24 Nov 02:42
    # ends in nothing - a cycle that crashed and a cycle that finished looked the same.
    $null = $p.Handle
    if (-not $p.WaitForExit(3600000)) {
        $p.Kill()
        Say "OVER THE HOUR - killed. The box is one hour and it is his, not a target to be stretched."
    } else {
        Say ("the cycle exited " + $p.ExitCode)
    }
} finally { Pop-Location }
