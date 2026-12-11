const nodemailer = require('nodemailer');
const config = require('../config');
const logger = require('../utils/logger');
const { fromCode } = require('../errors/AppError');

const transport = nodemailer.createTransport({
  host: config.email.host,
  port: config.email.port,
  secure: config.email.secure,
  requireTLS: config.email.requireTLS,
  ...(config.email.user
    ? { auth: { user: config.email.user, pass: config.email.password } }
    : {}),
});

async function deliver({ to, subject, text }) {
  try {
    const result = await transport.sendMail({ from: config.email.from, to, subject, text });
    if (result.accepted.length === 0 || result.rejected.length > 0) {
      throw new Error('SMTP server did not accept the message.');
    }
    return { status: 'accepted', messageId: result.messageId };
  } catch (err) {
    logger.error({ err }, 'Email delivery failed');
    throw fromCode('DEPENDENCY_UNAVAILABLE', 'Email delivery is temporarily unavailable.');
  }
}

async function sendPasswordReset(email, link) {
  return deliver({
    to: email,
    subject: 'Reset your Resolve password',
    text: `Use this link to reset your Resolve password. This link expires soon and can only be used once:\n\n${link}\n\nIf you did not request this, you can ignore this email.`,
  });
}

async function sendInvitation(email, fullName, link) {
  return deliver({
    to: email,
    subject: 'You are invited to Resolve',
    text: `Hello ${fullName},\n\nSet up your Resolve account using this one-time link:\n\n${link}\n\nIf you were not expecting this invitation, contact your organization administrator.`,
  });
}

module.exports = { sendPasswordReset, sendInvitation };
