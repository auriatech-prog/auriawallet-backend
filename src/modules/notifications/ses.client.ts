import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { TransactionResponsePayload } from '../transactions/transactions.repository.js';
import { createTransactionReceipt } from './transaction-receipt.js';

export function createSesReceiptSender(
  env: NodeJS.ProcessEnv = process.env,
  client?: Pick<SESClient, 'send'>,
) {
  const region = env.AWS_REGION?.trim();
  const fromEmail = env.SES_FROM_EMAIL?.trim();

  if (!region || !fromEmail) {
    throw new Error('Para enviar comprobantes se requieren AWS_REGION y SES_FROM_EMAIL');
  }

  const ses = client ?? new SESClient({ region, maxAttempts: 1 });

  return async (recipientEmail: string, transaction: TransactionResponsePayload): Promise<void> => {
    const receipt = createTransactionReceipt(transaction);

    await ses.send(new SendEmailCommand({
      Source: fromEmail,
      Destination: { ToAddresses: [recipientEmail] },
      Message: {
        Subject: { Data: receipt.subject, Charset: 'UTF-8' },
        Body: {
          Text: { Data: receipt.text, Charset: 'UTF-8' },
          Html: { Data: receipt.html, Charset: 'UTF-8' },
        },
      },
    }), { abortSignal: AbortSignal.timeout(5000) });
  };
}
