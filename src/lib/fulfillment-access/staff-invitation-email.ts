import "server-only";

import { z } from "zod";
import { applicationOrigin } from "@/lib/auth/origin";

export const staffInvitationSignInPath = "/login?next=%2Ffulfillment%2Finvitations";

const emailAddress = z.email().max(254);
const sendScope = "https://www.googleapis.com/auth/gmail.send";
const tokenResponse = z.object({ access_token: z.string().min(1), scope: z.literal(sendScope) });
const sentMessage = z.object({ id: z.string().min(1) });

type DeliveryResult = "sent" | "manual" | "failed" | "unconfirmed";

export async function sendStaffInvitationEmail(recipient: string): Promise<DeliveryResult> {
  const { FULFILLMENT_STAFF_EMAIL_FROM, FULFILLMENT_GMAIL_CLIENT_ID,
    FULFILLMENT_GMAIL_CLIENT_SECRET, FULFILLMENT_GMAIL_REFRESH_TOKEN } = process.env;
  if (!FULFILLMENT_STAFF_EMAIL_FROM || !FULFILLMENT_GMAIL_CLIENT_ID ||
      !FULFILLMENT_GMAIL_CLIENT_SECRET || !FULFILLMENT_GMAIL_REFRESH_TOKEN) return "manual";
  const sender = emailAddress.safeParse(FULFILLMENT_STAFF_EMAIL_FROM);
  const to = emailAddress.safeParse(recipient);
  if (!sender.success || !to.success) return "failed";

  let accessToken: string;
  let signIn: URL;
  try {
    signIn = new URL(staffInvitationSignInPath, applicationOrigin());
    if (signIn.protocol !== "https:") return "failed";
    const token = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: FULFILLMENT_GMAIL_CLIENT_ID,
        client_secret: FULFILLMENT_GMAIL_CLIENT_SECRET,
        refresh_token: FULFILLMENT_GMAIL_REFRESH_TOKEN,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!token.ok) return "failed";
    const credentials = tokenResponse.safeParse(await token.json());
    if (!credentials.success) return "failed";
    accessToken = credentials.data.access_token;
  } catch {
    return "failed";
  }

  const message = [
    `From: Strada Fulfillment <${sender.data}>`,
    `To: <${to.data}>`,
    "Subject: Your Strada Fulfillment staff invitation",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    "You have a staff invitation in Strada Fulfillment.",
    "",
    "Sign in using this email address and choose Accept access under Staff invitations.",
    signIn.href,
    "",
    "If you need a sign-in or access to the private pilot site, contact your workspace administrator.",
  ].join("\r\n");

  try {
    const response = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender.data)}/messages/send`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ raw: Buffer.from(message, "utf8").toString("base64url") }),
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      },
    );
    if (response.status >= 500) return "unconfirmed";
    if (!response.ok) return "failed";
    return sentMessage.safeParse(await response.json()).success ? "sent" : "unconfirmed";
  } catch {
    return "unconfirmed";
  }
}
