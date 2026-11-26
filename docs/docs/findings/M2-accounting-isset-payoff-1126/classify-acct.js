// Hand classification of EVERY numeric pointer on the 15 formerly-500 accounting routes, keyed by ROUTE and pointer.
const fs=require("fs");
const [,, probe, report, out]=process.argv;
const tagged=new Set(Object.keys(JSON.parse(fs.readFileSync(report,"utf8")).money.pointers));
const C="COMPUTED MONEY (in no column)", K="COLUMN MONEY", N="NOT MONEY";
const rules=[ // [route regex, pointer regex, class, reason]
 [/reports\/balance-sheet$/,/./,C,"closing balances, subtotals and totals summed from journal_line.debit/credit by getLedgerTotals; no model has these fields"],
 [/reports\/trial-balance$/,/./,C,"per-account closing debit/credit, period totalDebit/totalCredit, the grand totals and their difference: all sums over journal lines"],
 [/reports\/profit-and-loss$/,/./,C,"row amounts, section totals, previous-period amounts, gross/net profit and the five highlights: all sums over journal lines"],
 [/reports\/expenses$/,/share$/,N,"a percentage of the period's expense (0-100, one decimal); derived FROM money, compared exactly, not an amount"],
 [/reports\/expenses$/,/./,C,"expense per building, per ledger account and the period total: sums over journal lines"],
 [/reports\/health-check$/,/mismatches$/,N,"a count of subledgers that disagree with their control account"],
 [/reports\/health-check$/,/tolerance$/,C,"a money THRESHOLD constant (0.01) the health check itself applies; UNCOMPARED - PostgreSQL 500"],
 [/reports\/health-check$/,/./,C,"control-account balance vs subledger sum and their difference; UNCOMPARED - PostgreSQL 500"],
 [/accounting\/chart$/,/./,C,"per-account debit, credit, balance and group totals summed from journal lines; UNCOMPARED - PostgreSQL 500"],
 [/accounting\/ledger-accounts$/,/./,C,"per-account balance summed from journal lines; UNCOMPARED - PostgreSQL 500"],
 [/accounting\/opening-balances$/,/entry\/totalAmount$/,K,"JournalEntry.totalAmount; UNCOMPARED - PostgreSQL 500"],
 [/accounting\/opening-balances$/,/./,K,"JournalLine.debit / JournalLine.credit of the opening entry; UNCOMPARED - PostgreSQL 500"],
 [/accounting\/settings$/,/catchUp\/total$/,N,"a count of events waiting to be posted (previewBooksCatchUp), not an amount"],
 [/accounting\/settings$/,/entryCount$/,N,"a count of journal entries"],
 [/system-start\/(change-)?preview$/,/./,N,"record counts: invoices and payments before the date, entries to reverse, events to post after"],
 [/\/expenses$/,/expenses\/\[\]\/amount$/,K,"Expense.amount"],
 [/\/expenses$/,/\/(pages|total)$/,N,"paging: page count and row count. /data/total is a COUNT here and MONEY on reports/expenses"],
 [/summary-by-category$/,/./,C,"sum of Expense.amount per category and the grand total; no column holds it"],
];
const lines=fs.readFileSync(probe,"utf8").split(/\r?\n/);const s=lines.indexOf("--NUMERIC");const rows=[];
for(const l of lines.slice(s+1)){const m=/^(EQ  |DIFF) (\S+) (\S+) n=(\d+)\/(\d+) sum=(\S+)\/(\S+)/.exec(l);if(!m)continue;
 const r=rules.find(([a,b])=>a.test(m[2])&&b.test(m[3]));if(!r){console.error("STOP: NO CLASSIFICATION FOR",m[2],m[3]);process.exit(1)}
 const compared=+m[5]>0;
 rows.push({route:m[2],pointer:m[3],class:r[2],reason:r[3],taggedByTheDerivedMap:tagged.has(m[3]),valuesMongo:+m[4],valuesPostgres:+m[5],sumMongo:+m[6],sumPostgres:+m[7],everyValueEqualInOrder:m[1]==="EQ  ",comparedOnBothSides:compared})}
const money=rows.filter(r=>r.class!==N);
const summary={numericRoutePointers:rows.length,money:money.length,columnMoney:rows.filter(r=>r.class===K).length,computedMoney:rows.filter(r=>r.class===C).length,notMoney:rows.filter(r=>r.class===N).length,
 moneyTaggedByTheDerivedMap:money.filter(r=>r.taggedByTheDerivedMap).length,notMoneyTaggedByTheDerivedMap:rows.filter(r=>r.class===N&&r.taggedByTheDerivedMap).map(r=>r.route+" "+r.pointer),
 moneyUntagged:money.filter(r=>!r.taggedByTheDerivedMap).map(r=>r.route+" "+r.pointer),
 moneyComparedOnBothSidesAndEqual:money.filter(r=>r.comparedOnBothSides&&r.everyValueEqualInOrder).length,moneyComparedAndDifferent:money.filter(r=>r.comparedOnBothSides&&!r.everyValueEqualInOrder).map(r=>r.route+" "+r.pointer),moneyNeverCompared:money.filter(r=>!r.comparedOnBothSides).map(r=>r.route+" "+r.pointer)};
fs.writeFileSync(out,JSON.stringify({note:"Every numeric leaf on the admin requests of this lane's 15 formerly-500 routes, classified BY HAND per route and pointer. Values re-fetched from both harness sides after judged run 1 (probe-run1.txt). Scale 1 everywhere: no value is transformed.",summary,rows},null,1)+"\n");
console.log(JSON.stringify(summary,null,1));
