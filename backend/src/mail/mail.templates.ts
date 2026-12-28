import { AccountStatus } from '@prisma/client';
import { getSocietyTimezone } from '../common/time.utils';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface BookingEmailContext {
  firstName: string;
  amenityName: string;
  location?: string | null;
  startTime: Date;
  endTime: Date;
  wing: string;
  flatNumber: number;
  penaltyHours?: number;
  penaltyDays?: number;
  weekendPenaltyDays?: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSlotWindow(
  startTime: Date,
  endTime: Date,
): { dateLabel: string; timeLabel: string } {
  const timeZone = getSocietyTimezone();
  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(startTime);

  const timeFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  return {
    dateLabel,
    timeLabel: `${timeFmt.format(startTime)} – ${timeFmt.format(endTime)}`,
  };
}

function wrapLayout(
  title: string,
  badgeLabel: string,
  badgeBg: string,
  badgeColor: string,
  bodyHtml: string,
): string {
  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background-color:#FAF9F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F1F1D;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E7E5DF;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid #F0EEE8;background:#FFFFFF;">
              <div style="font-size:18px;font-weight:700;color:#1F1F1D;">Eastern Groves · Open Society</div>
              <div style="margin-top:10px;display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${badgeBg};color:${badgeColor};">
                ${escapeHtml(badgeLabel)}
              </div>
              <h1 style="margin:12px 0 0;font-size:22px;line-height:1.3;color:#1F1F1D;">${escapeHtml(title)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px;font-size:14px;line-height:1.6;color:#454440;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid #F0EEE8;background:#FAF9F6;font-size:12px;color:#8A8881;">
              Eastern Groves Society Management · Automated notification
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function bookingDetailsCard(
  ctx: BookingEmailContext,
  dateLabel: string,
  timeLabel: string,
): string {
  const locationRow = ctx.location
    ? `<tr><td style="padding:4px 0;color:#8A8881;">Location</td><td style="padding:4px 0;font-weight:600;color:#1F1F1D;text-align:right;">${escapeHtml(ctx.location)}</td></tr>`
    : '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0;padding:14px 16px;background:#FAF9F6;border:1px solid #EFECE5;border-radius:12px;font-size:13px;">
    <tr><td style="padding:4px 0;color:#8A8881;">Amenity</td><td style="padding:4px 0;font-weight:600;color:#1F1F1D;text-align:right;">${escapeHtml(ctx.amenityName)}</td></tr>
    ${locationRow}
    <tr><td style="padding:4px 0;color:#8A8881;">Date</td><td style="padding:4px 0;font-weight:600;color:#1F1F1D;text-align:right;">${escapeHtml(dateLabel)}</td></tr>
    <tr><td style="padding:4px 0;color:#8A8881;">Time</td><td style="padding:4px 0;font-weight:600;color:#1F1F1D;text-align:right;">${escapeHtml(timeLabel)}</td></tr>
    <tr><td style="padding:4px 0;color:#8A8881;">Residence</td><td style="padding:4px 0;font-weight:600;color:#1F1F1D;text-align:right;">Wing ${escapeHtml(ctx.wing)} · Flat ${ctx.flatNumber}</td></tr>
  </table>`;
}

export function renderBookingConfirmedEmail(
  ctx: BookingEmailContext,
): RenderedEmail {
  const { dateLabel, timeLabel } = formatSlotWindow(ctx.startTime, ctx.endTime);
  const policyNote =
    ctx.penaltyHours !== undefined && ctx.penaltyDays !== undefined
      ? `Free cancellation is available up to ${ctx.penaltyHours} hour(s) before start time. Late cancellations or no-shows incur a ${ctx.penaltyDays}-day (${ctx.weekendPenaltyDays ?? ctx.penaltyDays}-day weekend) suspension.`
      : 'Please arrive on time or cancel ahead if your plans change.';

  const subject = `Booking Confirmed: ${ctx.amenityName} (${dateLabel})`;
  const text = [
    `Hi ${ctx.firstName},`,
    '',
    `Your booking for ${ctx.amenityName} is confirmed.`,
    `Date: ${dateLabel}`,
    `Time: ${timeLabel}`,
    `Residence: Wing ${ctx.wing} - Flat ${ctx.flatNumber}`,
    '',
    policyNote,
  ].join('\n');

  const html = wrapLayout(
    'Your booking is confirmed',
    'Confirmed',
    '#ECFDF5',
    '#047857',
    `<p style="margin:0 0 8px;">Hi ${escapeHtml(ctx.firstName)},</p>
     <p style="margin:0;">Your reservation has been confirmed with the following details:</p>
     ${bookingDetailsCard(ctx, dateLabel, timeLabel)}
     <p style="margin:12px 0 0;font-size:12px;color:#8A8881;">${escapeHtml(policyNote)}</p>`,
  );

  return { subject, text, html };
}

export function renderBookingWaitlistedEmail(
  ctx: BookingEmailContext,
): RenderedEmail {
  const { dateLabel, timeLabel } = formatSlotWindow(ctx.startTime, ctx.endTime);
  const subject = `Waitlisted: ${ctx.amenityName} (${dateLabel})`;
  const text = [
    `Hi ${ctx.firstName},`,
    '',
    `The slot for ${ctx.amenityName} is currently full, so you have been added to the waitlist.`,
    `Date: ${dateLabel}`,
    `Time: ${timeLabel}`,
    `Residence: Wing ${ctx.wing} - Flat ${ctx.flatNumber}`,
    '',
    'If a confirmed resident cancels, you will be automatically confirmed in queue order and notified by email (waitlist-promoted bookings are exempt from penalties).',
  ].join('\n');

  const html = wrapLayout(
    'You are on the waitlist',
    'Waitlisted',
    '#FFFBEB',
    '#B45309',
    `<p style="margin:0 0 8px;">Hi ${escapeHtml(ctx.firstName)},</p>
     <p style="margin:0;">This slot is currently full, and we have placed you in the waitlist queue:</p>
     ${bookingDetailsCard(ctx, dateLabel, timeLabel)}
     <p style="margin:12px 0 0;font-size:13px;color:#5C5B56;">If an existing booking is cancelled, the system will automatically confirm your slot and email you immediately. Auto-confirmed waitlist bookings are exempt from cancellation and no-show penalties.</p>`,
  );

  return { subject, text, html };
}

export function renderWaitlistPromotedEmail(
  ctx: BookingEmailContext,
): RenderedEmail {
  const { dateLabel, timeLabel } = formatSlotWindow(ctx.startTime, ctx.endTime);
  const subject = `Waitlist Confirmed! ${ctx.amenityName} (${dateLabel})`;
  const text = [
    `Hi ${ctx.firstName},`,
    '',
    `Good news — a previous booking was cancelled and your waitlisted slot for ${ctx.amenityName} is now CONFIRMED.`,
    `Date: ${dateLabel}`,
    `Time: ${timeLabel}`,
    `Residence: Wing ${ctx.wing} - Flat ${ctx.flatNumber}`,
    '',
    'Because this slot was auto-confirmed from the waitlist, cancellation and no-show penalties are waived.',
  ].join('\n');

  const html = wrapLayout(
    'Your waitlisted slot is now confirmed!',
    'Promoted from Waitlist',
    '#ECFDF5',
    '#047857',
    `<p style="margin:0 0 8px;">Hi ${escapeHtml(ctx.firstName)},</p>
     <p style="margin:0;">A previous resident cancelled their booking, so your waitlisted request has been <strong>automatically confirmed</strong>:</p>
     ${bookingDetailsCard(ctx, dateLabel, timeLabel)}
     <p style="margin:12px 0 0;padding:10px 12px;border-radius:10px;background:#ECFDF5;color:#065F46;font-size:12px;">
       Note: Because this booking was auto-confirmed from the waitlist, late-cancellation and no-show penalties do not apply.
     </p>`,
  );

  return { subject, text, html };
}

export function renderBookingCancelledEmail(
  ctx: BookingEmailContext,
): RenderedEmail {
  const { dateLabel, timeLabel } = formatSlotWindow(ctx.startTime, ctx.endTime);
  const subject = `Booking Cancelled: ${ctx.amenityName} (${dateLabel})`;
  const text = [
    `Hi ${ctx.firstName},`,
    '',
    `Your booking for ${ctx.amenityName} on ${dateLabel} (${timeLabel}) has been cancelled.`,
  ].join('\n');

  const html = wrapLayout(
    'Your booking has been cancelled',
    'Cancelled',
    '#F3F1EC',
    '#5C5B56',
    `<p style="margin:0 0 8px;">Hi ${escapeHtml(ctx.firstName)},</p>
     <p style="margin:0;">This reservation has been cancelled:</p>
     ${bookingDetailsCard(ctx, dateLabel, timeLabel)}`,
  );

  return { subject, text, html };
}

export function renderRegistrationPendingEmail(
  firstName: string,
  username: string,
): RenderedEmail {
  const subject = 'Eastern Groves: Registration Received (Pending Approval)';
  const text = [
    `Hi ${firstName},`,
    '',
    `Thanks for registering on Eastern Groves (username: ${username}).`,
    'Your account is currently pending approval by society management. We will email you as soon as your account is activated.',
  ].join('\n');

  const html = wrapLayout(
    'Registration received',
    'Pending Approval',
    '#FFFBEB',
    '#B45309',
    `<p style="margin:0 0 8px;">Hi ${escapeHtml(firstName)},</p>
     <p style="margin:0;">Thank you for registering with Eastern Groves (username: <strong>${escapeHtml(username)}</strong>).</p>
     <p style="margin:12px 0 0;">A society administrator will verify your residence details and approve your account shortly. You will receive another email once you can sign in.</p>`,
  );

  return { subject, text, html };
}

export function renderAccountStatusChangedEmail(params: {
  firstName: string;
  status: AccountStatus;
  reason?: string | null;
  loginUrl: string;
}): RenderedEmail {
  const reasonText = params.reason ? `Reason: ${params.reason}` : '';
  const reasonHtml = params.reason
    ? `<p style="margin:12px 0 0;padding:10px 12px;border-radius:10px;background:#FAF9F6;border:1px solid #EFECE5;font-size:13px;"><strong>Note:</strong> ${escapeHtml(params.reason)}</p>`
    : '';

  if (params.status === AccountStatus.ACTIVE) {
    return {
      subject: 'Eastern Groves: Your Account is Active',
      text: [
        `Hi ${params.firstName},`,
        '',
        'Your Eastern Groves resident account has been approved and activated. You can now sign in and book society amenities:',
        params.loginUrl,
      ].join('\n'),
      html: wrapLayout(
        'Your account is now active',
        'Approved & Active',
        '#ECFDF5',
        '#047857',
        `<p style="margin:0 0 8px;">Hi ${escapeHtml(params.firstName)},</p>
         <p style="margin:0;">Your Eastern Groves account has been approved and activated. You can now sign in to book amenities.</p>
         <p style="margin:20px 0 0;">
           <a href="${escapeHtml(params.loginUrl)}" style="display:inline-block;padding:11px 20px;border-radius:10px;background:#2C2C2A;color:#F1EFE8;text-decoration:none;font-weight:600;">Sign In to Eastern Groves</a>
         </p>`,
      ),
    };
  }

  const label =
    params.status === AccountStatus.REJECTED
      ? 'Registration Not Approved'
      : 'Account Deactivated';
  const bodyCopy =
    params.status === AccountStatus.REJECTED
      ? 'Your registration request for Eastern Groves was not approved by society management.'
      : 'Your Eastern Groves account has been deactivated by society management. You will not be able to sign in until it is reactivated.';

  return {
    subject: `Eastern Groves: ${label}`,
    text: [`Hi ${params.firstName},`, '', bodyCopy, reasonText]
      .filter(Boolean)
      .join('\n'),
    html: wrapLayout(
      label,
      params.status === AccountStatus.REJECTED ? 'Rejected' : 'Deactivated',
      '#FFF1F2',
      '#BE123C',
      `<p style="margin:0 0 8px;">Hi ${escapeHtml(params.firstName)},</p>
       <p style="margin:0;">${escapeHtml(bodyCopy)}</p>
       ${reasonHtml}
       <p style="margin:12px 0 0;font-size:12px;color:#8A8881;">Please contact the Eastern Groves society office if you believe this was a mistake.</p>`,
    ),
  };
}

export function renderPasswordResetEmail(params: {
  firstName: string;
  resetUrl: string;
  expiresMinutes: number;
}): RenderedEmail {
  const subject = 'Eastern Groves: Reset Your Password';
  const text = [
    `Hi ${params.firstName},`,
    '',
    'We received a request to reset your Eastern Groves password.',
    `Open the link below within ${params.expiresMinutes} minutes to set a new password:`,
    params.resetUrl,
    '',
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');

  const html = wrapLayout(
    'Reset your password',
    'Password Recovery',
    '#F3F1EC',
    '#2C2C2A',
    `<p style="margin:0 0 8px;">Hi ${escapeHtml(params.firstName)},</p>
     <p style="margin:0;">We received a request to reset your Eastern Groves password. This link is valid for <strong>${params.expiresMinutes} minutes</strong> and can only be used once.</p>
     <p style="margin:20px 0;">
       <a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;padding:12px 22px;border-radius:10px;background:#2C2C2A;color:#F1EFE8;text-decoration:none;font-weight:600;">Reset Password</a>
     </p>
     <p style="margin:0;font-size:12px;color:#8A8881;word-break:break-all;">Or paste this link into your browser:<br>${escapeHtml(params.resetUrl)}</p>
     <p style="margin:14px 0 0;font-size:12px;color:#8A8881;">If you did not request a password reset, you can safely ignore this email.</p>`,
  );

  return { subject, text, html };
}

export function renderPasswordChangedEmail(firstName: string): RenderedEmail {
  const subject = 'Eastern Groves: Your Password Was Changed';
  const text = [
    `Hi ${firstName},`,
    '',
    'Your Eastern Groves account password was successfully changed.',
    'If you did not perform this change, please contact the society office immediately.',
  ].join('\n');

  const html = wrapLayout(
    'Password updated',
    'Security Notice',
    '#ECFDF5',
    '#047857',
    `<p style="margin:0 0 8px;">Hi ${escapeHtml(firstName)},</p>
     <p style="margin:0;">Your Eastern Groves account password was successfully updated.</p>
     <p style="margin:12px 0 0;font-size:12px;color:#8A8881;">If you did not make this change, please contact the society office immediately.</p>`,
  );

  return { subject, text, html };
}
