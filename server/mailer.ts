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
  const key = process.env.RESEND_API_KEY?.trim() ?? "";
  const from = process.env.RESEND_FROM?.trim() ?? "";
  if (!key || !from || !companyEmail(mail.to)) return "stored";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [mail.to],
        subject: mail.subject.slice(0, 180),
        text: mail.body.slice(0, 4000),
      }),
    });
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
