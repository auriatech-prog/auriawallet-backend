import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockConnect } = vi.hoisted(() => ({
  mockConnect: vi.fn(),
}));

vi.mock("../src/config/database.js", () => ({
  pool: { connect: mockConnect },
}));

import {
  executeAtomicOperation,
} from "../src/modules/transactions/transactions.repository.js";

import { transferTransactionSchema } from "../src/modules/transactions/transactions.schema.js";

const input = {
  userId: "user-1",
  idempotencyKey: "11111111-1111-4111-8111-111111111111",
  endpoint: "POST /api/transactions/convert",
  rawPayload: { fromCurrency: "USD", toCurrency: "EUR", amount: "10.00" },
  type: "convert" as const,
  fromCurrency: "USD" as const,
  toCurrency: "EUR" as const,
  amountDebited: "10.00",
  amountCredited: "9.20",
  exchangeRate: "0.92",
};

describe("transaction repository idempotency and locking", () => {
  let query: ReturnType<typeof vi.fn>;
  let release: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    query = vi.fn();
    release = vi.fn();
    mockConnect.mockResolvedValue({ query, release });
  });

  it("replays the matching request even when payload properties arrive in a different order", async () => {
    const body = {
      transactionId: "tx-1",
      type: "convert" as const,
      fromCurrency: "USD" as const,
      toCurrency: "EUR" as const,
      amountDebited: "10.00",
      amountCredited: "9.20",
      exchangeRate: "0.92",
      createdAt: "2026-11-25T10:00:00.000Z",
    };
    query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{
          endpoint: input.endpoint,
          request_hash: createHash("sha256").update(JSON.stringify({
            endpoint: input.endpoint,
            payload: { amount: "10.00", fromCurrency: "USD", toCurrency: "EUR" },
          })).digest("hex"),
          response_status: 200,
          response_body: body,
        }],
      })
      .mockResolvedValueOnce({});

    const result = await executeAtomicOperation(input);

    expect(result).toEqual({ statusCode: 200, body, isCached: true });
    expect(query).toHaveBeenCalledTimes(4);
    expect(release).toHaveBeenCalledOnce();
  });

  it("rejects reuse of an idempotency key with a different payload", async () => {
    query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        rows: [{
          endpoint: input.endpoint,
          request_hash: "different-request-hash",
        }],
      })
      .mockResolvedValueOnce({});

    await expect(executeAtomicOperation(input)).rejects.toMatchObject({
      statusCode: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
    expect(query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(release).toHaveBeenCalledOnce();
  });

  it("looks up an internal alias and rejects transfers to the sender's own wallet", async () => {
    const alias = "auria.1234567890abcdef1234567890abcdef";
    const payload = { currency: "ARS", amount: "10.00", recipientAlias: alias.toUpperCase() };
    expect(transferTransactionSchema.parse(payload).recipientAlias).toBe(alias);
    expect(transferTransactionSchema.safeParse({
      ...payload, recipientEmail: "destinatario@example.com",
    }).success).toBe(false);
    expect(transferTransactionSchema.safeParse({
      currency: "ARS", amount: "10.00", recipientEmail: "destinatario@example.com",
    }).success).toBe(true);

    query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "wallet-1" }] })
      .mockResolvedValueOnce({ rows: [{ id: "wallet-1" }] })
      .mockResolvedValueOnce({});

    await expect(executeAtomicOperation({
      ...input,
      endpoint: "POST /api/transactions/transfer",
      rawPayload: payload,
      type: "transfer",
      recipientEmail: undefined,
      recipientAlias: alias,
      fromCurrency: "ARS",
      toCurrency: "ARS",
      amountCredited: "10.00",
      exchangeRate: "1",
    })).rejects.toMatchObject({ statusCode: 400, code: "SELF_TRANSFER" });
    expect(query).toHaveBeenNthCalledWith(5, "SELECT id FROM wallets WHERE alias = $1", [alias]);
    expect(query).toHaveBeenLastCalledWith("ROLLBACK");
  });

  it("records separate notifications for the sender and recipient of a transfer", async () => {
    query.mockResolvedValue({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "wallet-1" }] })
      .mockResolvedValueOnce({ rows: [{ id: "wallet-2" }] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ amount: "20.00" }] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ id: "tx-3", created_at: new Date() }] });

    await expect(executeAtomicOperation({
      ...input,
      endpoint: "POST /api/transactions/transfer",
      type: "transfer",
      recipientEmail: "destinatario@example.com",
      recipientAlias: undefined,
      toCurrency: "USD",
      amountCredited: "10.00",
      exchangeRate: "1",
    })).resolves.toMatchObject({ statusCode: 201 });

    const alerts = query.mock.calls.filter(([sql]) => sql.includes("INSERT INTO notifications"));
    expect(alerts).toEqual([
      [expect.stringContaining("u.in_app_notifications_enabled"), [
        "wallet-2", "Recibiste una transferencia", "Se acreditaron 10.00 USD en tu billetera.",
      ]],
      [expect.stringContaining("u.in_app_notifications_enabled"), [
        "wallet-1", "Enviaste una transferencia", "Enviaste 10.00 USD desde tu billetera.",
      ]],
    ]);
    expect(query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("locks both currency balances in alphabetical order before applying changes", async () => {
    query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: "wallet-1" }] })
      .mockResolvedValueOnce({
        rows: [
          { currency: "EUR", amount: "20.00" },
          { currency: "USD", amount: "30.00" },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ amount: "20.00" }] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ id: "tx-2", created_at: new Date() }] })
      .mockResolvedValueOnce({});

    const result = await executeAtomicOperation(input);
    const lockCall = query.mock.calls[4];

    expect(lockCall[0]).toContain("ORDER BY currency");
    expect(lockCall[0]).toContain("FOR UPDATE");
    expect(lockCall[1][1]).toEqual(["EUR", "USD"]);
    expect(result.statusCode).toBe(201);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO idempotency_keys"), [
      input.userId, input.idempotencyKey, input.endpoint, expect.any(String), 200, JSON.stringify(result.body),
    ]);
    expect(query).toHaveBeenLastCalledWith("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });
});
