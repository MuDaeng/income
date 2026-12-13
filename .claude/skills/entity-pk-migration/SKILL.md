---
name: entity-pk-migration
description: Staged deploy for changing an entity's primary key or FK-referenced columns under TypeORM synchronize, plus the Token table caveat. Use when a change touches the PK of a table that a foreign key references, or Token's PK/columns.
---

# Changing a PK under `synchronize`

Changing the PK of a table that a foreign key uses fails in `synchronize` (`Cannot drop index 'PRIMARY': needed in a foreign key constraint`), and a failed boot can leave half-applied changes (e.g. a renamed column keeping its old enum type). Deploy in stages, each its own branch pushed to master:

1. Remove the `@ManyToOne`/`@JoinColumn` relations involved (keep ones the code reads with `relations` if they don't block the change) and deploy. `synchronize` drops those FKs, then changes the PKs/columns (new PK columns get their `default`).
2. The user inserts the parent rows the new FKs will reference directly in the DB (e.g. `INSERT IGNORE INTO account (userId, id, securityCompany, accountType) SELECT DISTINCT userId, 1, 'SAMSUNG', 'NORMAL' FROM user_balance;`). Push step 3 only as a branch until they confirm.
3. Restore the relations and deploy; the FKs are recreated.

Tell the user about this plan before starting: each stage is a separate deploy, and step 2 is theirs.

## Token table

Changing `Token`'s PK/columns with existing rows breaks `synchronize` (existing rows got `userId` 0 → FK failure, the app won't boot). Empty the table first (`DELETE FROM token;`, everyone logs in again once).
