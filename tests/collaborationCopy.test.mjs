import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/collaborationCopy.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { invitationAccessDescription } = await import(`data:text/javascript,${encodeURIComponent(outputText)}`);

test("Family access describes recipe notes and the role required to add recipes on either plan", () => {
  const free = invitationAccessDescription("family", false);
  assert.equal(free, invitationAccessDescription("family", true));
  assert.match(free, /read recipes.*notes or memories/i);
  assert.match(free, /requires Contributor access/);
});

test("Contributor invitations explain who needs Plus when the owner's plan changes", () => {
  const plus = invitationAccessDescription("contributor", true);
  assert.match(plus, /add recipes and edit your own/);
  assert.match(plus, /free account/);

  const free = invitationAccessDescription("contributor", false);
  assert.match(free, /cookbook owner to have Plus/);
  assert.match(free, /Family invitation/);
  assert.doesNotMatch(free, /add recipes/);

  const unknown = invitationAccessDescription("contributor", null);
  assert.match(unknown, /while the cookbook owner has Plus/);
});
