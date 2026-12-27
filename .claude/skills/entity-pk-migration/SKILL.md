---
name: entity-pk-migration
description: How to write the migration that changes an entity's primary key or FK-referenced columns, plus the Token table caveat. Use when a change touches the PK of a table that a foreign key references, or Token's PK/columns.
---

# Changing a PK in a migration

The generated SQL is not enough: MySQL refuses to drop a PK that a foreign key uses (`Cannot drop index 'PRIMARY': needed in a foreign key constraint`), and a new FK fails when its parent rows are missing. Generate the migration, then reorder `up` by hand into one migration:

1. Drop the foreign keys that use the PK, on both sides.
2. Change the columns and the PK. Give new PK columns their value for existing rows.
3. Insert the parent rows the new FKs will reference (e.g. `INSERT IGNORE INTO account (userId, id, securityCompany, accountType) SELECT DISTINCT userId, 1, 'SAMSUNG', 'NORMAL' FROM user_balance;`).
4. Create the foreign keys again.

MySQL DDL can't be rolled back, so a failure in the middle leaves a half-changed table. Before merging, run it on a copy of a database with real rows and compare row counts. Tell the user before starting, and ask them to take a manual DB snapshot right before the deploy.

## Token table

Existing `Token` rows can't be given a valid new key. Empty the table in the migration before changing it (everyone logs in again once), and tell the user first.
