-- Ticket 94 plant (ticket 92's, repeated on the ticket-94 code): ONE CENT on ONE PostgreSQL journal line of the Ledger Account whose credit total
-- drifted in the wave (6afd5935cb73743928a01ded, 60882.3). Lane database t94_accounting_pg_plant only.
\set ON_ERROR_STOP on
SELECT current_database();
UPDATE journal_line SET credit = credit + 0.01
 WHERE id = (SELECT jl.id FROM journal_line jl JOIN ledger_account la ON la.id = jl.ledger_account_id
              WHERE la.legacy_id = '6afd5935cb73743928a01ded' AND jl.credit > 0 ORDER BY jl.legacy_id LIMIT 1)
RETURNING legacy_id, credit;
