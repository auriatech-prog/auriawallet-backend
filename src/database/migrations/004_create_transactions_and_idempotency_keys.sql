CREATE TABLE transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id UUID NOT NULL REFERENCES wallets(id),
    type TEXT NOT NULL CHECK (type IN ('buy', 'sell', 'convert')),
    from_currency TEXT NOT NULL,
    to_currency TEXT NOT NULL,
    amount_debited NUMERIC(18, 4) NOT NULL,
    amount_credited NUMERIC(18, 4) NOT NULL,
    exchange_rate NUMERIC(18, 10) NOT NULL,
    status TEXT NOT NULL DEFAULT 'completed',
    email_status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX transactions_wallet_history
    ON transactions (wallet_id, created_at DESC, id DESC);

CREATE TABLE idempotency_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    idempotency_key UUID NOT NULL,
    endpoint TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    response_status INTEGER NOT NULL,
    response_body JSONB NOT NULL,
    UNIQUE (user_id, idempotency_key)
);
