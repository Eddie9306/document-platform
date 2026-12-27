import { Injectable, Logger } from "@nestjs/common";
import { renderFile } from "ejs";
import { join } from "node:path";

// Provider messages can contain account addresses. Log only known diagnostic categories.
async function rejectionReason(response: Response) {
  const error = await response.json().catch(() => null);
  const message = typeof error?.message === "string" ? error.message : "";
  if (/only send testing emails to your own email address/i.test(message))
    return "Test sender restricted to the Resend account email.";
  if (/domain.*not verified/i.test(message))
    return "Sender domain is unverified.";
  if (error?.name === "invalid_api_key") return "Invalid API key.";
  if (error?.name === "restricted_api_key")
    return "API key permissions are restricted.";
  return "Check the request in the Resend dashboard logs.";
}

@Injectable()
export class ResendService {
  private readonly logger = new Logger(ResendService.name);

  async sendVerification(email: string, token: string): Promise<boolean> {
    const key = process.env.RESEND_API_KEY;
    if (!key) return false;
    try {
      const url = new URL("/verify-email", process.env.PUBLIC_APP_URL);
      url.searchParams.set("token", token);
      const html = await renderFile(
        join(process.cwd(), "views/emails/verify-email.ejs"),
        { verificationUrl: url.href },
      );
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || "onboarding@resend.dev",
          to: [email],
          subject: "Verify your Folio email address",
          html,
          text:
            "Confirm your email address by opening the link and choosing Verify email. The link expires in 24 hours.\n\n" +
            url.href,
        }),
      });
      if (!response.ok)
        this.logger.warn(
          `Resend rejected verification email (HTTP ${response.status}). ${await rejectionReason(response)}`,
        );
      return response.ok;
    } catch {
      this.logger.warn("Unable to submit verification email to Resend.");
      return false;
    }
  }
}
