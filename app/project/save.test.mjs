// Run: node --test app/project/save.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { saveCopy } from "./save.ts";
import { AlreadyExistsError } from "../storage/storage.ts";

// In-memory stand-in for a Project: only create is used.
function project() {
  const files = new Map();
  return {
    files,
    async create(path, text) {
      if (files.has(path)) throw new AlreadyExistsError();
      files.set(path, text);
      return "1";
    },
  };
}

test("saveCopy picks the next free copy name", async () => {
  const p = project();
  assert.equal(await saveCopy(p, "scripts/Heist.fountain", "a"), "scripts/Heist (copy).fountain");
  assert.equal(await saveCopy(p, "scripts/Heist.fountain", "b"), "scripts/Heist (copy 2).fountain");
  assert.equal(p.files.get("scripts/Heist (copy 2).fountain"), "b");
});
