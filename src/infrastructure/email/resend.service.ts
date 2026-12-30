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

  sendVerification(email: string, token: string, change = false) {
    return this.send(email, token, change ? "email change" : "verification");
  }

  sendReset(email: string, token: string) {
    return this.send(email, token, "password recovery");
  }

  private async send(
    email: string,
    token: string,
    kind: "verification" | "password recovery" | "email change",
  ): Promise<boolean> {
    const reset = kind === "password recovery";
    const subject = reset
      ? "Reset your Folio password"
      : kind === "email change"
        ? "Confirm your new Folio email address"
        : "Verify your Folio email address";
    const heading = reset ? "Reset your password" : "Verify your email address";
    const instructions = reset
      ? "Open the link below to choose a new password for your Folio account."
      : kind === "email change"
        ? "If you requested this change in Folio Settings, open the link and choose Verify email. This address will become the sign-in and recovery email for that account."
        : "Open the link below, then choose Verify email to confirm this address for your Folio account.";
    const expires = reset ? "30 minutes" : "24 hours";
    const key = process.env.RESEND_API_KEY;
    if (!key) return false;
    try {
      const url = new URL(
        reset ? "/reset-password" : "/verify-email",
        process.env.PUBLIC_APP_URL,
      );
      url.searchParams.set("token", token);
      const html = await renderFile(
        join(process.cwd(), "views/emails/account-link.ejs"),
        {
          url: url.href,
          subject,
          heading,
          instructions,
          expires,
          action: reset ? "Choose a new password" : "Verify email address",
        },
      );
      return this.deliver(
        email,
        kind,
        subject,
        instructions + " This link expires in " + expires + ".\n\n" + url.href,
        html,
      );
    } catch {
      this.logger.warn(`Unable to render ${kind} email.`);
      return false;
    }
  }

  async sendViewerVerification(
    email: string,
    linkToken: string,
    key: string,
    target: "document" | "room" | "request" = "document",
  ) {
    try {
      const url = new URL(
        (target === "document" ? "/view/" : "/" + target + "/") +
          linkToken +
          "/access/verify",
        process.env.PUBLIC_APP_URL,
      );
      url.searchParams.set("key", key);
      const roomUrl =
        target === "room" ? new URL("/room/" + linkToken, url).href : null;
      const subject =
        target === "room"
          ? "Your private room invitation"
          : target === "request"
            ? "Verify your email to open a document request"
            : "Verify your email to open a document";
      const instructions =
        target === "room"
          ? "Open the invitation and confirm your email to view the private client room."
          : target === "request"
            ? "Confirm your email address to open your assigned checklist."
            : "Open the link below and confirm to view the shared document.";
      const html = await renderFile(
        join(process.cwd(), "views/emails/account-link.ejs"),
        {
          roomUrl,
          url: url.href,
          subject,
          heading:
            target === "room"
              ? "Open your client room"
              : "Verify document access",
          instructions,
          expires: "15 minutes",
          action: "Review access",
        },
      );
      return this.deliver(
        email,
        "viewer verification",
        subject,
        instructions +
          (roomUrl ? "\nReturn to this room: " + roomUrl : "") +
          "\n\n" +
          url.href,
        html,
      );
    } catch {
      this.logger.warn("Unable to render viewer verification email.");
      return false;
    }
  }

  async sendInvitation(email: string, workspace: string, token: string) {
    try {
      const url = new URL("/invitation", process.env.PUBLIC_APP_URL);
      url.searchParams.set("token", token);
      const subject = "Your Folio workspace invitation";
      const instructions =
        "You have been invited to join " +
        workspace +
        ". Sign in with the invited email address to accept.";
      const html = await renderFile(
        join(process.cwd(), "views/emails/account-link.ejs"),
        {
          url: url.href,
          subject,
          heading: "Join your team",
          instructions,
          expires: "7 days",
          action: "Review invitation",
        },
      );
      return this.deliver(
        email,
        "workspace invitation",
        subject,
        instructions + "\n\n" + url.href,
        html,
      );
    } catch {
      this.logger.warn("Unable to render workspace invitation email.");
      return false;
    }
  }

  async sendSharedLink(email: string, url: string) {
    const subject = "A document was shared with you";
    const instructions = "Open the secure link to access the document.";
    const html = await renderFile(
      join(process.cwd(), "views/emails/account-link.ejs"),
      {
        url,
        subject,
        heading: subject,
        instructions,
        expires: null,
        footer: "A workspace member shared this link with your address.",
        action: "Open document",
      },
    );
    return this.deliver(
      email,
      "document share",
      subject,
      instructions + "\n\n" + url,
      html,
    );
  }

  async sendRequestNotice(
    email: string,
    publicToken: string,
    requestId: string,
    reminder: boolean,
  ) {
    const url = new URL("/request/" + publicToken, process.env.PUBLIC_APP_URL)
      .href;
    const subject = reminder
      ? "Reminder: documents are due"
      : "You have a document request";
    const instructions = reminder
      ? "Open your request to see which PDFs are still needed."
      : "Open your private request to see your checklist.";
    const html = await renderFile(
      join(process.cwd(), "views/emails/account-link.ejs"),
      {
        url,
        subject,
        heading: subject,
        instructions,
        expires: null,
        footer: "This email concerns a request assigned to you.",
        action: "Open request",
      },
    );
    return this.deliver(
      email,
      "document request",
      subject,
      instructions + "\n\n" + url,
      html,
      (reminder ? "request-due/" : "request-open/") + requestId,
    );
  }

  async sendDocumentOpened(
    email: string,
    name: string,
    workspaceId: string,
    documentId: string,
    day: string,
  ) {
    const url = new URL(
      "/app/" + workspaceId + "/documents/" + documentId + "/analytics",
      process.env.PUBLIC_APP_URL,
    );
    const subject = "Your document was opened";
    const instructions = name + " was opened in Folio.";
    const html = await renderFile(
      join(process.cwd(), "views/emails/account-link.ejs"),
      {
        url: url.href,
        subject,
        heading: subject,
        instructions,
        expires: null,
        action: "View document activity",
      },
    );
    return this.deliver(
      email,
      "document opening",
      subject,
      instructions + "\n\n" + url.href,
      html,
      "document-open/" + documentId + "/" + day,
    );
  }

  private async deliver(
    email: string,
    kind: string,
    subject: string,
    text: string,
    html?: string,
    idempotencyKey?: string,
  ) {
    const key = process.env.RESEND_API_KEY;
    if (!key) return false;
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || "onboarding@resend.dev",
          to: [email],
          subject,
          text,
          html,
        }),
      });
      if (!response.ok)
        this.logger.warn(
          `Resend rejected ${kind} email (HTTP ${response.status}). ${await rejectionReason(response)}`,
        );
      return response.ok;
    } catch {
      this.logger.warn(`Unable to submit ${kind} email to Resend.`);
      return false;
    }
  }
}
