export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailTransport {
  readonly providerName: string;
  send(message: EmailMessage): Promise<{ delivered: boolean; provider: string }>;
}

/**
 * Pluggable email transport:
 * - Uses Resend API automatically when RESEND_API_KEY + EMAIL_FROM are configured.
 * - Falls back to non-blocking structured log transport in local development.
 */
export function createEmailTransport(): EmailTransport {
  const resendKey = process.env.RESEND_API_KEY;
  const fromAddr = process.env.EMAIL_FROM || 'FlowBoard <notifications@flowboard.local>';

  if (resendKey) {
    return {
      providerName: 'resend',
      async send(message: EmailMessage) {
        try {
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: fromAddr,
              to: [message.to],
              subject: message.subject,
              text: message.text,
            }),
            signal: AbortSignal.timeout(5000),
          });
          return { delivered: res.ok, provider: 'resend' };
        } catch {
          return { delivered: false, provider: 'resend' };
        }
      },
    };
  }

  return {
    providerName: 'console',
    async send(message: EmailMessage) {
      // Never log email bodies or recipient tokens to stdout/log aggregators
      if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'production') {
        console.warn(`[Email] suppressed console transport: ${message.subject}`);
      }
      return { delivered: false, provider: 'console' };
    },
  };
}
