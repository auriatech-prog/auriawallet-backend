import type { TransactionResponsePayload } from '../transactions/transactions.repository.js';
import { createTransactionReceipt } from './transaction-receipt.js';

export class ReceiptFunctionError extends Error {
  constructor(readonly status: number) {
    super(`La función de comprobantes respondió HTTP ${status}`);
    this.name = 'ReceiptFunctionError';
  }
}

export function createReceiptFunctionSender(url: string, secret: string) {
  return async (recipientEmail: string, transaction: TransactionResponsePayload): Promise<void> => {
    const receipt = createTransactionReceipt(transaction);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transactionId: transaction.transactionId, recipientEmail, ...receipt }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });

    await response.body?.cancel();
    if (response.status !== 204) {
      throw new ReceiptFunctionError(response.status);
    }
  };
}
