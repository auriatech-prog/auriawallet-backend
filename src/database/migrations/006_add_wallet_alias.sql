ALTER TABLE wallets
    ADD COLUMN alias TEXT NOT NULL DEFAULT ('auria.' || replace(gen_random_uuid()::text, '-', '')),
    ADD CONSTRAINT wallets_alias_unique UNIQUE (alias);
