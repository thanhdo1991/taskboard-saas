import { env } from '../env';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailResult {
  sent: boolean;
  reason?: string;
}

/**
 * The seam for outbound email (§1.2 decision table, PRD Q6).
 * Invite links are always copyable, so an email failure must never block the flow.
 */
export interface EmailService {
  sendInvite(message: EmailMessage): Promise<EmailResult>;
}

/** Development transport: logs the message instead of sending it. Never throws. */
export class ConsoleEmailSender implements EmailService {
  async sendInvite(message: EmailMessage): Promise<EmailResult> {
    try {
      console.info(
        `[email:console] to=${message.to} subject="${message.subject}"\n${message.text}`,
      );
      return { sent: true };
    } catch (error) {
      return { sent: false, reason: (error as Error).message };
    }
  }
}

/** P1: a real provider. Present so the interface is exercised, disabled in P0. */
export class SmtpEmailSender implements EmailService {
  async sendInvite(_message: EmailMessage): Promise<EmailResult> {
    return { sent: false, reason: 'smtp transport is not configured in P0' };
  }
}

/** Transport that never sends and never fails — used by tests. */
export class NoopEmailSender implements EmailService {
  async sendInvite(_message: EmailMessage): Promise<EmailResult> {
    return { sent: false, reason: 'email transport disabled' };
  }
}

export function createEmailService(): EmailService {
  switch (env.EMAIL_TRANSPORT) {
    case 'smtp':
      return new SmtpEmailSender();
    case 'none':
      return new NoopEmailSender();
    case 'console':
    default:
      return new ConsoleEmailSender();
  }
}

export const emailService: EmailService = createEmailService();

export function buildInviteEmail(input: {
  to: string;
  workspaceName: string;
  inviterName: string;
  role: string;
  inviteUrl: string;
}): EmailMessage {
  return {
    to: input.to,
    subject: `${input.inviterName} invited you to ${input.workspaceName} on Team Task Board`,
    text: [
      `${input.inviterName} invited you to join the workspace "${input.workspaceName}" as ${input.role}.`,
      '',
      `Accept the invite: ${input.inviteUrl}`,
      '',
      'This link can be used once and expires in 7 days.',
    ].join('\n'),
  };
}
