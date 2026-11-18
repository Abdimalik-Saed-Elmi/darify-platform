<#
    DOES THE QUEUE STILL SAY `next`?  (the owner's item J, 18 November 2026 20:15 section 7)

    Rule 1 of the loop's seven: it re-invokes only while an item says `next`, and an EMPTY QUEUE ENDS
    IT. That rule used to live in my own behaviour, which was fine for a session-scoped loop and is not
    fine for a timer that survives a reboot: a scheduled task with nobody reading it would wake every
    cycle for ever, doing nothing, and the owner's own warning is that "the day someone reads it as
    'the work continues' is the day we lose a night to a process that was politely doing nothing."

    So rule 1 becomes a FUNCTION with an exit code, and the task's first step.

    Exit 0 = at least one item says `next`.  Exit 3 = nothing does, so the loop must end.
    Exit 2 = the queue could not be read at all, which is NOT the same answer as "nothing is next" and
             must never be treated as one: a missing or unreadable file means stop and say so, not
             "everything is finished".

    Only the STATUS column is read - the third cell of a table row - because the word "next" appears
    all over the rulings column in sentences like "comes to me as its own item" and a substring match
    on the whole line would keep this loop alive on prose.
#>
[CmdletBinding()]
param(
    [string] $QueuePath
)

# Resolved in the body, not in the param default: $PSScriptRoot is not reliably bound there under
# Windows PowerShell 5.1, and the first version of this failed with "Cannot bind argument to parameter
# 'Path' because it is an empty string" - a scheduled task's first step must not have that in it.
if ([string]::IsNullOrWhiteSpace($QueuePath)) {
    $here = Split-Path -Parent $MyInvocation.MyCommand.Path
    $QueuePath = Join-Path $here "..\..\docs\owner\QUEUE.md"
}

if (-not (Test-Path -LiteralPath $QueuePath)) {
    Write-Output "queue-has-next: COULD NOT READ the queue at $QueuePath - stopping rather than guessing"
    exit 2
}

$lines = @(Get-Content -LiteralPath $QueuePath -Encoding utf8 -ErrorAction Stop)
if ($lines.Count -eq 0) {
    Write-Output "queue-has-next: the queue is EMPTY as a file, which is not the same as 'no item is next' - stopping"
    exit 2
}

<#
    THE BOUNDARY IS DECLARED IN THE FILE, NOT GUESSED FROM ITS SHAPE.

    Two guesses were tried and both were wrong. Reading the whole file found seventeen items "next",
    seven of them in tables of rounds finished weeks ago - so rule 1 could never have fired and a
    scheduled task would have woken for ever on rows nobody was working from, which is precisely the
    "politely doing nothing" the owner warned about. Reading only the first table found one item,
    because the live queue is two editions deep whenever a new note lands in front of the old one.

    So QUEUE.md carries a marker and this reads above it. A missing marker is exit 2 - "I cannot tell" -
    and never exit 3, because "I cannot tell" and "the work is finished" must not share an answer.
#>
$boundary = ($lines | Select-String -SimpleMatch -Pattern "LIVE-QUEUE-ENDS-HERE" | Select-Object -First 1)
if ($null -eq $boundary) {
    Write-Output "queue-has-next: the LIVE-QUEUE-ENDS-HERE marker is GONE from $QueuePath. Stopping: I cannot tell live work from the record, and I will not read the whole file and call old rows next."
    exit 2
}
$live = $lines[0..($boundary.LineNumber - 2)]

$nextItems = @()
foreach ($line in $live) {
    if (-not $line.StartsWith("|")) { continue }
    if ($line -match "^\|\s*#\s*\|") {
        continue
    }
    $cells = $line.Split("|")
    # "| id | item | status | ruling |" splits to ["", id, item, status, ruling, ""]
    if ($cells.Count -lt 4) { continue }
    $id = $cells[1].Trim()
    $status = $cells[3].Trim()
    if ($id -eq "#" -or $id -match "^-+$") { continue }
    if ($status -match "(?i)\bnext\b") { $nextItems += "$id ($status)" }
}

if ($nextItems.Count -eq 0) {
    Write-Output "queue-has-next: NOTHING says next - the loop ends here (rule 1)"
    exit 3
}

Write-Output ("queue-has-next: " + $nextItems.Count + " item(s) say next: " + ($nextItems -join "; "))
exit 0
