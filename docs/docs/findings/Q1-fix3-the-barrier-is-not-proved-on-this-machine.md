Q1 fix 3 landed and the barrier is NOT proved: this machine cannot tell the two mechanisms apart

Fix 3 replaced a collision that depended on wait(100) overlapping with one
that meets at a barrier. The mechanism is right and the reason is in the
test. WHAT I COULD NOT DO IS SHOW IT CHANGES THE OUTCOME, and the attempt is
worth more written down than the claim would have been.

Measured, both ways, 10 runs each against a live single-node replica set on
27196, with a temporary assertion that the collision HAPPENED (entries > 2,
i.e. somebody was sent back):

  ARM A  barrier present (fix 3)          collided 10 of 10
  ARM B  barrier removed (the old way)    collided 10 of 10

So on an idle 4-core machine the old mechanism collides every time too, and a
10/10 discriminates nothing - the owner's third explanation, the machine,
applied to my own measurement rather than to the one it was aimed at.

The condition that does discriminate is named in the sibling case's own
comment: the no-barrier version "passed on a quiet machine and failed under
six CPU burners". I tried to reproduce that and the attempt was unsound by
construction: I started 8 burners with a 150-second lifetime around an arm
that needs far longer, so the load would have expired mid-arm, and at 8
burners on 4 cores the processor queue hit 100 and a single run took over two
minutes. I stopped it rather than report a number taken under a load that was
not there for most of it.

I then tried to measure the mechanism directly in-process to afford more
rounds, and that was worse: it collided 0 of 20 in BOTH arms because I
reimplemented the claim as a bare updateMany instead of calling
claimBooksRepost, so it was not the mechanism under test at all. Same fault as
inventing a checksum formula instead of using the one the migration uses - a
probe that does not call the real code measures the probe.

WHAT IS TRUE: the suite passes 4 of 4 with 0 skipped against a live replica
set, both cases now share one makeBarrier(n), and the committed tree is
byte-identical to what ran (hash 9da0e201 on disk and at HEAD).

WHAT IS NOT ESTABLISHED: that the barrier changes the outcome on any machine.
It removes a dependency on scheduling, which is an argument from the code and
not a measurement, and the reviewer asked for it on exactly that ground. The
measurement that would settle it is arm B under the gate's own five-shard
whole-suite run - the load the owner named for Q1b - and it belongs with that
ticket rather than guessed at here.
