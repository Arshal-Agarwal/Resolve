const mockSendMail = jest.fn();
const mockCreateTransport = jest.fn(() => ({ sendMail: mockSendMail }));

jest.mock('nodemailer', () => ({
  createTransport: mockCreateTransport,
}));

const originalSmtpEnvironment = {
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_SECURE: process.env.SMTP_SECURE,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASSWORD: process.env.SMTP_PASSWORD,
  EMAIL_FROM: process.env.EMAIL_FROM,
};

function loadEmailService(port, secure) {
  process.env.SMTP_HOST = 'smtp.gmail.com';
  process.env.SMTP_PORT = String(port);
  process.env.SMTP_SECURE = String(secure);
  process.env.SMTP_USER = 'sender@gmail.com';
  process.env.SMTP_PASSWORD = 'test-app-password';
  delete process.env.EMAIL_FROM;
  jest.resetModules();
  return require('../../src/services/emailService');
}

describe('emailService SMTP transport', () => {
  beforeEach(() => {
    mockCreateTransport.mockClear();
    mockSendMail.mockReset().mockResolvedValue({
      accepted: ['recipient@example.com'],
      rejected: [],
      messageId: 'message-1',
    });
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(originalSmtpEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('uses mandatory STARTTLS and the Gmail account as the default sender on port 587', async () => {
    const emailService = loadEmailService(587, false);

    expect(mockCreateTransport).toHaveBeenLastCalledWith({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'sender@gmail.com', pass: 'test-app-password' },
    });

    await expect(
      emailService.sendInvitation(
        'recipient@example.com',
        'Test User',
        'https://resolve.example/set-password?token=token',
      ),
    ).resolves.toEqual({ status: 'accepted', messageId: 'message-1' });
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Resolve <sender@gmail.com>',
        to: 'recipient@example.com',
        subject: 'You are invited to Resolve',
      }),
    );
  });

  it('uses implicit SSL on port 465 when configured', () => {
    loadEmailService(465, true);

    expect(mockCreateTransport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        requireTLS: false,
      }),
    );
  });
});
