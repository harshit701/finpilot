import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Transactional email over Nodemailer + Gmail SMTP (v1 decision). Delivery
 * failures are logged and swallowed: callers must never surface them, since
 * a visible failure would act as an account-existence signal (Stories 1.5,
 * 1.8). When SMTP is not configured the message is printed to a dev mailbox
 * instead (outside production), so local development works without
 * credentials.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter?: Transporter;

  constructor(private readonly configService: ConfigService) {
    const host = configService.get<string>('SMTP_HOST');
    const user = configService.get<string>('SMTP_USER');
    const pass = configService.get<string>('SMTP_PASS');

    if (host && user && pass) {
      const port = Number(configService.get<string>('SMTP_PORT') ?? 465);
      this.transporter = createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });
    }
  }

  async send(message: MailMessage): Promise<void> {
    if (!this.transporter) {
      // The log line never carries the body: it would contain the emailed
      // link (Story 9.7). Locally the message is shown in a dev mailbox that
      // is plain terminal output, not a log, and never in production or tests.
      this.logger.warn(
        `SMTP not configured; an email was not sent. Subject: "${message.subject}"`,
      );
      if (!['production', 'test'].includes(process.env.NODE_ENV ?? '')) {
        process.stdout.write(
          `
--- dev mailbox: to ${message.to} ---
${message.subject}

${message.text}
--- end ---

`,
        );
      }
      return;
    }

    try {
      await this.transporter.sendMail({
        from: this.configService.get<string>('MAIL_FROM'),
        ...message,
      });
    } catch (err) {
      this.logger.error(
        `Failed to deliver "${message.subject}"`,
        err instanceof Error ? err.stack : undefined,
      );
    }
  }

  private appUrl(path: string): string {
    const base =
      this.configService.get<string>('APP_BASE_URL') ?? 'http://localhost:5173';
    return `${base.replace(/\/$/, '')}${path}`;
  }

  sendVerificationEmail(to: string, token: string) {
    return this.send({
      to,
      subject: 'Confirm your email for FinPilot',
      text: `Confirm your email address so we know this account is yours:\n\n${this.appUrl(`/verify?token=${token}`)}\n\nThe link works once and expires in 24 hours. If you did not create a FinPilot account, you can ignore this email.`,
    });
  }

  sendPasswordResetEmail(to: string, token: string) {
    return this.send({
      to,
      subject: 'Reset your FinPilot password',
      text: `Use this link to choose a new password:\n\n${this.appUrl(`/reset-password?token=${token}`)}\n\nThe link works once and expires in an hour. If you did not ask for this, you can ignore this email and your password stays the same.`,
    });
  }

  sendPasswordChangedEmail(to: string) {
    return this.send({
      to,
      subject: 'Your FinPilot password was changed',
      text: 'The password for your FinPilot account was just changed, and you were logged out everywhere. If this was not you, reset your password straight away.',
    });
  }
}
