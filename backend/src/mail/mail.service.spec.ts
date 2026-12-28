import { ConfigService } from '@nestjs/config';
import { AccountStatus } from '@prisma/client';
import { MailService } from './mail.service';

describe('MailService', () => {
  const makeConfig = (values: Record<string, string | undefined> = {}) =>
    ({
      get: (key: string) => values[key],
    }) as unknown as ConfigService;

  it('sends booking, account status, and password reset emails via dev JSON transport when SMTP_HOST is unset', async () => {
    const service = new MailService(
      makeConfig({ FRONTEND_URL: 'https://easterngroves.example.com' }),
    );
    const sendMailSpy = jest
      .spyOn((service as any).transporter, 'sendMail')
      .mockResolvedValue({ messageId: 'msg-1' });

    const okConfirmed = await service.sendBookingConfirmed('asha@example.com', {
      firstName: 'Asha',
      amenityName: 'Badminton Court',
      startTime: new Date('2026-04-20T13:30:00.000Z'),
      endTime: new Date('2026-04-20T14:00:00.000Z'),
      wing: 'A',
      flatNumber: 402,
      penaltyHours: 2,
      penaltyDays: 1,
      weekendPenaltyDays: 2,
    });
    expect(okConfirmed).toBe(true);
    expect(sendMailSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'asha@example.com',
        subject: expect.stringContaining('Booking Confirmed: Badminton Court'),
      }),
    );

    await service.sendPasswordReset(
      'asha@example.com',
      'Asha',
      'raw-token-123',
      30,
    );
    expect(sendMailSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: 'asha@example.com',
        html: expect.stringContaining(
          'https://easterngroves.example.com/reset-password?token=raw-token-123',
        ),
      }),
    );

    await service.sendAccountStatusChanged(
      'asha@example.com',
      'Asha',
      AccountStatus.ACTIVE,
    );
    expect(sendMailSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        subject: 'Eastern Groves: Your Account is Active',
      }),
    );
  });

  it('catches transport errors gracefully so failed SMTP calls do not throw', async () => {
    const service = new MailService(makeConfig());
    jest
      .spyOn((service as any).transporter, 'sendMail')
      .mockRejectedValue(new Error('SMTP connection refused'));

    const sent = await service.sendPasswordChanged('asha@example.com', 'Asha');
    expect(sent).toBe(false);
  });
});
