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
    [switch] $WhatIfOnly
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

Say "starting one cycle in $Repo"
Push-Location $Repo
try {
    # ONE HOUR, AND THE BOX IS HIS: "if it runs over, stop, write the line, and go back to the queue."
    $p = Start-Process -FilePath "claude" -ArgumentList @("-p", $prompt) -NoNewWindow -PassThru
    if (-not $p.WaitForExit(3600000)) {
        $p.Kill()
        Say "OVER THE HOUR - killed. The box is one hour and it is his, not a target to be stretched."
    } else {
        Say ("the cycle exited " + $p.ExitCode)
    }
} finally { Pop-Location }
