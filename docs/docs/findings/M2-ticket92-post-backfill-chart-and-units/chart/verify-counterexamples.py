# Ticket 92 review round: an INDEPENDENT check of the committed counterexamples, in exact rational
# arithmetic (Python Fractions hold each double's exact binary value). Run: python -I verify-counterexamples.py
import json
from fractions import Fraction
d = json.load(open("mongo-sum-is-not-exact.json"))
for e in d["examples"] + [d["worst"]]:
    exact = sum((Fraction(x) for x in e["lines"]), Fraction(0))
    print(json.dumps({"lines": len(e["lines"]), "mongoGroupSum": e["mongoGroupSum"], "exactRationalRounded": float(exact),
                      "exactSumAgrees": float(exact) == e["exactSum"], "mongoIsExact": float(exact) == e["mongoGroupSum"]}))
