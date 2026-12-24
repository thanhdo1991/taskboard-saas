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
 * **Never throws** — every implementation returns a result.
 */
export interface EmailService {
  sendInvite(message: EmailMessage): Promise<EmailResult>;
  /** FR-22 — password reset link (P2). */
  sendPasswordReset(message: EmailMessage): Promise<EmailResult>;
  /** FR-23 — email verification link (P2). */
  sendEmailVerification(message: EmailMessage): Promise<EmailResult>;
}

/** Development transport: logs the message instead of sending it. Never throws. */
export class ConsoleEmailSender implements EmailService {
  private print(message: EmailMessage): EmailResult {
    try {
      console.info(
        `[email:console] to=${message.to} subject="${message.subject}"\n${message.text}`,
      );
      return { sent: true };
    } catch (error) {
      return { sent: false, reason: (error as Error).message };
    }
  }

  async sendInvite(message: EmailMessage): Promise<EmailResult> {
    return this.print(message);
  }

  async sendPasswordReset(message: EmailMessage): Promise<EmailResult> {
    return this.print(message);
  }

  async sendEmailVerification(message: EmailMessage): Promise<EmailResult> {
    return this.print(message);
  }
}

/** P1: a real provider. Present so the interface is exercised, disabled in P0. */
export class SmtpEmailSender implements EmailService {
  async sendInvite(_message: EmailMessage): Promise<EmailResult> {
    return { sent: false, reason: 'smtp transport is not configured in P0' };
  }

  async sendPasswordReset(_message: EmailMessage): Promise<EmailResult> {
    return { sent: false, reason: 'smtp transport is not configured in P0' };
  }

  async sendEmailVerification(_message: EmailMessage): Promise<EmailResult> {
    return { sent: false, reason: 'smtp transport is not configured in P0' };
  }
}

/** Transport that never sends and never fails — used by tests. */
export class NoopEmailSender implements EmailService {
  async sendInvite(_message: EmailMessage): Promise<EmailResult> {
    return { sent: false, reason: 'email transport disabled' };
  }

  async sendPasswordReset(_message: EmailMessage): Promise<EmailResult> {
    return { sent: false, reason: 'email transport disabled' };
  }

  async sendEmailVerification(_message: EmailMessage): Promise<EmailResult> {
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

/** FR-22 — the reset email: single-use link, expiry, "ignore this email if you did not ask". */
export function buildPasswordResetEmail(input: {
  to: string;
  resetUrl: string;
  ttlMinutes: number;
}): EmailMessage {
  return {
    to: input.to,
    subject: 'Reset your Team Task Board password',
    text: [
      'We received a request to reset your Team Task Board password.',
      '',
      `Reset your password: ${input.resetUrl}`,
      '',
      `This link can be used once and expires in ${input.ttlMinutes} minutes.`,
      'Signing in with a new password signs you out everywhere else.',
      '',
      'If you did not ask for this, ignore this email — your password will not change.',
    ].join('\n'),
  };
}

/** FR-23 — the verification email: single-use link, expiry. */
export function buildEmailVerificationEmail(input: {
  to: string;
  verifyUrl: string;
  ttlHours: number;
}): EmailMessage {
  return {
    to: input.to,
    subject: 'Verify your email address',
    text: [
      'Welcome to Team Task Board — please confirm this is your email address.',
      '',
      `Verify your email: ${input.verifyUrl}`,
      '',
      `This link can be used once and expires in ${input.ttlHours} hours.`,
      '',
      'If you did not create an account, ignore this email.',
    ].join('\n'),
  };
}
