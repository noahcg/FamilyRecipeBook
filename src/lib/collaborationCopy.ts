import type { BookInvitation } from "@/lib/types";

export const FAMILY_ACCESS = "Read recipes, react, and add notes or memories. Adding recipes as a guest requires Contributor access in a Plus cookbook.";

export function invitationAccessDescription(role: BookInvitation["role"], ownerHasPlus: boolean | null): string {
  if (role === "family") return FAMILY_ACCESS;

  if (ownerHasPlus === false) {
    return "This Contributor invitation requires the cookbook owner to have Plus. Ask the keeper for a Family invitation to read recipes and add notes or memories.";
  }

  if (ownerHasPlus === null) {
    return "Contributors can add recipes and edit their own while the cookbook owner has Plus. A free account is enough to join.";
  }

  return "Read recipes, react, and add notes or memories. You can also add recipes and edit your own. A free account is enough to join as a Contributor.";
}
