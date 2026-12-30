import { z } from "zod";

// Only compact for comparison. Preserve spacing, accents and joiners in the
// saved name, including scripts that use zero-width characters between letters.
const invisible = /[\s\u0085\u00ad\u034f\u061c\u115f-\u1160\u17b4-\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff8\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}]/gu;

export function isValidDisplayName(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const name = value.trim();
  if (name.length > 200 || Array.from(name).length > 100 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) return false;
  const compact = name.replace(invisible, "").toLowerCase();
  return compact.length > 0 && compact !== "unnamedprofile";
}

export const profileNameSchema = z.object({
  full_name: z.string().trim().refine(isValidDisplayName, {
    message: "Enter a name or nickname of up to 100 characters.",
  }),
});

export type ProfileNameInput = z.infer<typeof profileNameSchema>;
