import nodemailer from "nodemailer";
import { companyEmail, type Mail } from "../src/handover";

export async function sendVerification(to: string, code: string) {
  return deliverMail({
    id: "verify",
    requestId: "verify",
    to,
    toName: to,
    subject: "رمز التحقق لفارس",
    body: `رمز التحقق: ${code}\nينتهي خلال ١٠ دقائق. إذا ما طلبتي الرمز، تجاهلي الرسالة.`,
    href: null,
    createdAt: new Date().toISOString(),
  });
}

export async function deliverMail(mail: Mail) {
  if (!companyEmail(mail.to)) {
    console.error(JSON.stringify({ mail: "skipped", company: false }));
    return "stored";
  }
  const message = {
    to: mail.to,
    subject: mail.subject.slice(0, 180),
    text: mail.body.slice(0, 4000),
  };
  if (process.env.RESEND_API_KEY?.trim()) {
    try {
      if (await deliverWithResend(message)) return "sent";
    } catch (error) {
      console.error(JSON.stringify({ mail: "resend_failed", detail: error instanceof Error ? error.message : "unknown" }));
    }
  }
  if (await deliverWithSmtp(message)) return "sent";
  return "stored";
}

async function deliverWithResend(message: { to: string; subject: string; text: string }) {
  const key = process.env.RESEND_API_KEY?.trim() ?? "";
  const from = sender();
  if (!key || !from) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text }),
  });
  if (!response.ok) {
    console.error(JSON.stringify({ mail: "resend_rejected", status: response.status, detail: (await response.text()).slice(0, 300) }));
    return false;
  }
  return true;
}

async function deliverWithSmtp(message: { to: string; subject: string; text: string }) {
  const host = process.env.SMTP_HOST?.trim() ?? "";
  const user = process.env.SMTP_USER?.trim() ?? "";
  const pass = process.env.SMTP_PASS?.trim() ?? "";
  const from = process.env.SMTP_FROM?.trim() || user;
  if (!host || !user || !pass || !from) {
    console.error(JSON.stringify({ mail: "smtp_skipped", host: host.length > 0, user: user.length > 0, pass: pass.length > 0 }));
    return false;
  }
  const port = Number(process.env.SMTP_PORT || (host.includes("resend.com") ? 465 : 587));
  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port === 587,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 8000,
      auth: { user, pass },
    });
    await transporter.sendMail({ from, to: message.to, subject: message.subject, text: message.text });
    return true;
  } catch (error) {
    console.error(JSON.stringify({ mail: "smtp_failed", detail: error instanceof Error ? error.message : "unknown" }));
    return false;
  }
}

function sender() {
  return process.env.RESEND_FROM?.trim() || process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim() || "";
}
