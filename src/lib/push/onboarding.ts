import "server-only";
import { after } from "next/server";
import webPush from "web-push";
import { isAdminConfigured, isAdminEmail } from "@/lib/admin";
import { createServiceClient } from "@/lib/supabase/service";
import { configureWebPush } from "./vapid";

interface Delivery {
  user_id: string;
  subscription_id: string;
  admin_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lease_id: string;
}

type Outcome = "sent" | "retry" | "expired" | "failed";

async function deliver(row: Delivery): Promise<Outcome> {
  const payload = {
    title: "Home Cooked",
    body: "A new member finished setup.",
    url: `/app/admin/users/${row.user_id}`,
    tag: `onboarding-${row.user_id}`,
  };
  try {
    await webPush.sendNotification({
      endpoint: row.endpoint,
      keys: { p256dh: row.p256dh, auth: row.auth },
    }, JSON.stringify(payload), { TTL: 3600, urgency: "high", timeout: 10000 });
    return "sent";
  } catch (cause) {
    // Never log push exceptions. They can contain subscription credentials.
    const status = typeof cause === "object" && cause && "statusCode" in cause
      ? Number(cause.statusCode) : 0;
    if (status === 404 || status === 410) return "expired";
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) return "failed";
    return "retry";
  }
}

export async function drainOnboardingPushes() {
  if (process.env.ONBOARDING_PUSH_ENABLED !== "true") return { paused: true };
  if (!isAdminConfigured() || !configureWebPush()) throw new Error("Push configuration missing");
  const admin = createServiceClient();
  const { data, error } = await admin.rpc("claim_onboarding_pushes", { batch_size: 20 });
  if (error) throw new Error("Unable to claim setup alerts");

  // Subscription holders can lose admin access between registration and delivery.
  const recipients = new Map<string, Promise<"allowed" | "failed" | "retry">>();
  async function checkAdmin(id: string): Promise<"allowed" | "failed" | "retry"> {
    const { data, error } = await admin.auth.admin.getUserById(id);
    if (error) return error.status === 404 ? "failed" : "retry";
    const user = data.user;
    return user?.email_confirmed_at && isAdminEmail(user.email) &&
      !(user.banned_until && Date.parse(user.banned_until) > Date.now()) ? "allowed" : "failed";
  }

  const rows = (data ?? []) as Delivery[];
  const settled = await Promise.allSettled(rows.map(async (row) => {
    if (!recipients.has(row.admin_id)) recipients.set(row.admin_id, checkAdmin(row.admin_id));
    const recipient = await recipients.get(row.admin_id)!;
    const result = recipient === "allowed" ? await deliver(row) : recipient;
    const { data: updated, error } = await admin.rpc("finish_onboarding_push", {
      target_user_id: row.user_id, target_subscription_id: row.subscription_id,
      target_lease_id: row.lease_id, result,
    });
    if (error || !updated) throw new Error("Unable to finalize setup alert");
    return result;
  }));
  if (settled.some((row) => row.status === "rejected")) throw new Error("Setup alert lease incomplete");
  const count = (value: Outcome) => settled.filter((row) => row.status === "fulfilled" && row.value === value).length;
  return { sent: count("sent"), retry: count("retry"), failed: count("failed"), expired: count("expired") };
}

// The scheduled worker also drains native iOS events and retries if the web
// response is interrupted. Waking it here keeps web signup alerts immediate.
export function scheduleOnboardingPushes() {
  if (process.env.ONBOARDING_PUSH_ENABLED !== "true") return;
  after(async () => {
    try {
      await drainOnboardingPushes();
    } catch {
      console.error("[onboarding] Push delivery needs a scheduled retry.");
    }
  });
}
