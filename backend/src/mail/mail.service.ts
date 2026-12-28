import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountStatus } from '@prisma/client';
import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import {
  BookingEmailContext,
  RenderedEmail,
  renderAccountStatusChangedEmail,
  renderBookingCancelledEmail,
  renderBookingConfirmedEmail,
  renderBookingWaitlistedEmail,
  renderPasswordChangedEmail,
  renderPasswordResetEmail,
  renderRegistrationPendingEmail,
  renderWaitlistPromotedEmail,
} from './mail.templates';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly fromAddress: string;
  private readonly frontendUrl: string;
  private readonly smtpConfigured: boolean;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('SMTP_HOST')?.trim();
    const port = Number(this.configService.get<string>('SMTP_PORT') || 587);
    const secure = this.configService.get<string>('SMTP_SECURE') === 'true';
    const user = this.configService.get<string>('SMTP_USER')?.trim();
    const pass = this.configService.get<string>('SMTP_PASS')?.trim();

    this.fromAddress =
      this.configService.get<string>('MAIL_FROM')?.trim() ||
      'Eastern Groves <no-reply@easterngroves.local>';
    this.frontendUrl = (
      this.configService.get<string>('FRONTEND_URL')?.trim() ||
      'http://localhost:4200'
    ).replace(/\/+$/, '');

    if (host) {
      this.smtpConfigured = true;
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: user ? { user, pass } : undefined,
      });
    } else {
      this.smtpConfigured = false;
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
      this.logger.warn(
        'SMTP_HOST not configured — emails will be logged to console in JSON transport mode.',
      );
    }
  }

  getFrontendUrl(): string {
    return this.frontendUrl;
  }

  async sendEmail(to: string, content: RenderedEmail): Promise<boolean> {
    try {
      const info = await this.transporter.sendMail({
        from: this.fromAddress,
        to,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });

      if (!this.smtpConfigured) {
        this.logger.log(
          `[DEV MAIL] To: ${to} | Subject: ${content.subject}\n${content.text}`,
        );
      } else {
        this.logger.log(
          `Email sent to ${to} (${content.subject}) [${info.messageId}]`,
        );
      }
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send email "${content.subject}" to ${to}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }

  async sendBookingConfirmed(
    to: string,
    ctx: BookingEmailContext,
  ): Promise<boolean> {
    return this.sendEmail(to, renderBookingConfirmedEmail(ctx));
  }

  async sendBookingWaitlisted(
    to: string,
    ctx: BookingEmailContext,
  ): Promise<boolean> {
    return this.sendEmail(to, renderBookingWaitlistedEmail(ctx));
  }

  async sendWaitlistPromoted(
    to: string,
    ctx: BookingEmailContext,
  ): Promise<boolean> {
    return this.sendEmail(to, renderWaitlistPromotedEmail(ctx));
  }

  async sendBookingCancelled(
    to: string,
    ctx: BookingEmailContext,
  ): Promise<boolean> {
    return this.sendEmail(to, renderBookingCancelledEmail(ctx));
  }

  async sendRegistrationPending(
    to: string,
    firstName: string,
    username: string,
  ): Promise<boolean> {
    return this.sendEmail(
      to,
      renderRegistrationPendingEmail(firstName, username),
    );
  }

  async sendAccountStatusChanged(
    to: string,
    firstName: string,
    status: AccountStatus,
    reason?: string | null,
  ): Promise<boolean> {
    return this.sendEmail(
      to,
      renderAccountStatusChangedEmail({
        firstName,
        status,
        reason,
        loginUrl: `${this.frontendUrl}/login`,
      }),
    );
  }

  async sendPasswordReset(
    to: string,
    firstName: string,
    rawToken: string,
    expiresMinutes: number,
  ): Promise<boolean> {
    const resetUrl = `${this.frontendUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
    return this.sendEmail(
      to,
      renderPasswordResetEmail({ firstName, resetUrl, expiresMinutes }),
    );
  }

  async sendPasswordChanged(to: string, firstName: string): Promise<boolean> {
    return this.sendEmail(to, renderPasswordChangedEmail(firstName));
  }
}
