ALTER TABLE transactions
    DROP CONSTRAINT transactions_type_check,
    ADD CONSTRAINT transactions_type_check
        CHECK (type IN ('buy', 'sell', 'convert', 'deposit', 'transfer'));
