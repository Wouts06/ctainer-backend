/**
 * Minimal email sender using the Resend HTTPS API (works on Render, no
 * SMTP ports needed).
 *
 * Env:
 *   RESEND_API_KEY  - API key from resend.com
 *   MAIL_FROM       - e.g. "ctainer <noreply@yourdomain.co.za>" (domain must be verified in Resend)
 */
export async function sendMail({ to, subject, html, text }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;

  if (!key || !from) {
    console.error("[mailer] RESEND_API_KEY / MAIL_FROM not configured - email not sent");
    return false;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ from, to: [to], subject, html, text })
    });

    if (!res.ok) {
      console.error("[mailer] Resend error:", res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error("[mailer] send failed:", err.message);
    return false;
  }
}
