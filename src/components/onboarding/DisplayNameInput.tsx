import type { UseFormRegisterReturn } from "react-hook-form";
import { Input } from "@/components/ui";

export function DisplayNameInput({ registration, error }: {
  registration: UseFormRegisterReturn<"full_name">;
  error?: string;
}) {
  return (
    <Input
      label="Your name"
      required
      autoComplete="name"
      enterKeyHint="go"
      placeholder="e.g. Katherine"
      hint="This is the name your family will see. A first name or nickname is fine."
      error={error}
      {...registration}
    />
  );
}
