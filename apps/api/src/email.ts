import type { Bindings } from "./bindings";

// One outbound email message.
export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

// Send one email through Mailpit in local dev, or Cloudflare Email Service.
export async function sendEmail(env: Bindings, message: EmailMessage) {
  const from = env.EMAIL_FROM;

  if (env.ENVIRONMENT === "development" && env.MAILPIT_URL) {
    const baseURL = env.MAILPIT_URL.replace(/\/$/, "");
    const res = await fetch(`${baseURL}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: { Email: from },
        To: [{ Email: message.to }],
        Subject: message.subject,
        Text: message.text,
        HTML: message.html,
      }),
    });
    if (!res.ok) {
      throw new Error(`Mailpit send failed with status ${res.status}`);
    }
    return;
  }

  await env.EMAIL.send({
    from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}
