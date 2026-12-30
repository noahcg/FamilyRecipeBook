"use server";

import { headers } from "next/headers";
import { getSafeRedirectPath } from "./safeRedirect";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import type { Profile } from "./types";

export async function getUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;
  return user;
}

export async function requireUser() {
  const user = await getUser();
  if (!user) {
    const requestHeaders = await headers();
    const path = getSafeRedirectPath(requestHeaders.get("x-home-cooked-destination"), "");
    if (requestHeaders.has("next-action") && /^\/(?:app|onboarding|complete-profile|invite|collections|r)(?:[/?]|$)/.test(path)) {
      redirect(`/sign-in?next=${encodeURIComponent(path)}`);
    }
    redirect("/sign-in");
  }
  return user;
}

export async function getProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const user = await getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  return data ?? null;
}

export async function requireProfile(): Promise<Profile> {
  const profile = await getProfile();
  if (!profile) redirect("/sign-in");
  return profile;
}

