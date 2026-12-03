import { setTimeout as wait } from 'node:timers/promises';
import { pool } from '../../config/database.js';
import type { TransactionResponsePayload } from '../transactions/transactions.repository.js';
import { createReceiptFunctionSender, ReceiptFunctionError } from './receipt-function.client.js';

type SendReceipt = ReturnType<typeof createReceiptFunctionSender>;
const retryDelays = [1000, 2000, 4000];

export function createReceiptNotifier(sendReceipt: SendReceipt, pause = wait) {
  return {
    async sendTransactionReceipt({
      userId,
      transaction,
    }: {
      userId: string;
      transaction: TransactionResponsePayload;
    }): Promise<void> {
      const { rows: [recipient] } = await pool.query<{ email: string }>(
        `SELECT u.email
         FROM transactions AS t
         JOIN wallets AS w ON w.id = t.wallet_id
         JOIN users AS u ON u.id = w.user_id
         WHERE t.id = $1 AND u.id = $2 AND t.email_status = 'pending'`,
        [transaction.transactionId, userId],
      );

      if (!recipient) return;

      let status: 'sent' | 'failed' = 'failed';
      for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
        try {
          await sendReceipt(recipient.email, transaction);
          status = 'sent';
          break;
        } catch (error) {
          const delay = retryDelays[attempt];
          // Retry explicit throttling only. A timeout can occur after SES accepted the email.
          if (delay === undefined || !(error instanceof ReceiptFunctionError) || error.status !== 429) {
            console.error('[Notifications] No se confirmó el envío del comprobante', transaction.transactionId,
              error instanceof ReceiptFunctionError ? error.status : error instanceof Error ? error.name : 'UnknownError');
            break;
          }
          await pause(delay);
        }
      }

      // Update separately so a database failure cannot cause another SES send.
      await pool.query(
        `UPDATE transactions SET email_status = $2
         WHERE id = $1 AND email_status = 'pending'`,
        [transaction.transactionId, status],
      );
    },
  };
}

let notifier: ReturnType<typeof createReceiptNotifier> | undefined;

export const transactionReceiptNotifier = {
  async sendTransactionReceipt(params: Parameters<ReturnType<typeof createReceiptNotifier>['sendTransactionReceipt']>[0]) {
    const url = process.env.RECEIPT_FUNCTION_URL?.trim();
    const secret = process.env.RECEIPT_FUNCTION_SECRET?.trim();
    if (!url || !secret) return;

    notifier ??= createReceiptNotifier(createReceiptFunctionSender(url, secret));
    await notifier.sendTransactionReceipt(params);
  },
};
