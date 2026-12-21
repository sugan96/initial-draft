// Run: node --test app/project/drafts.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { install } from "../storage/fake-indexeddb.mjs";

install();
const { deleteDraft, deleteDrafts, findDraft, putDraft } = await import("./drafts.ts");

test("deleteDrafts deletes every draft of one project and no other", async () => {
  await putDraft("k1", "scripts/Heist.fountain", "a", "v1");
  await putDraft("k1", "characters/maya.md", "b", "v1");
  await putDraft("k10", "scripts/Heist.fountain", "c", "v1"); // a key that starts with the same text
  await putDraft("drive:k1", "scripts/Heist.fountain", "d", "v1");
  await deleteDrafts("k1");
  assert.equal(await findDraft("k1", "scripts/Heist.fountain"), null);
  assert.equal(await findDraft("k1", "characters/maya.md"), null);
  assert.equal((await findDraft("k10", "scripts/Heist.fountain")).text, "c");
  assert.equal((await findDraft("drive:k1", "scripts/Heist.fountain")).text, "d");
  await deleteDraft("k10", "scripts/Heist.fountain");
  assert.equal(await findDraft("k10", "scripts/Heist.fountain"), null);
});
