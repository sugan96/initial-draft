// Run: node --test app/home/project.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProject, nameError, projectError, readPaper, writePaper } from "./project.ts";
import { AlreadyExistsError, NotFoundError } from "../storage/storage.ts";

// In-memory stand-in for a Project: only read and write are used.
function project() {
  const files = new Map();
  return {
    files,
    async read(path) {
      if (!files.has(path)) throw new NotFoundError();
      return { text: files.get(path), version: "1" };
    },
    async write(path, text) {
      files.set(path, text);
      return "1";
    },
  };
}

test("nameError", () => {
  assert.equal(nameError("Heist"), null);
  assert.ok(nameError("  "));
  assert.ok(nameError("a/b"));
  assert.ok(nameError(".."));
});

test("createProject writes the project layout and opens cleanly", async () => {
  const p = project();
  const made = [];
  const make = async (name) => {
    if (made.includes(name)) throw new AlreadyExistsError();
    made.push(name);
    return p;
  };
  assert.equal(await createProject(" Heist ", make), p);
  assert.deepEqual(made, ["Heist"]);
  assert.equal(p.files.get("project.json"), '{"version":1,"paper":"a4"}\n');
  assert.equal(p.files.get("scripts/Heist.fountain"), "");
  assert.equal(await readPaper(p), "a4");
  await writePaper(p, "letter");
  assert.equal(p.files.get("project.json"), '{"version":1,"paper":"letter"}\n');
  assert.equal(await readPaper(p), "letter");
  assert.equal(await projectError(p), null);
  await assert.rejects(createProject("Heist", make), /"Heist" already exists in this folder/);
  await assert.rejects(createProject("a/b", make), /can't contain/);
});

test("projectError rejects folders that are not projects", async () => {
  const p = project();
  assert.equal(await projectError(p), "Not a project folder.");
  const write = (t) => p.write("project.json", t, null);
  await write("{oops");
  assert.equal(await projectError(p), "The project settings are damaged and cannot be read.");
  await write('{"version":2}');
  assert.match(await projectError(p), /newer version/);
  await write("{}");
  assert.equal(await projectError(p), "The project settings are damaged and cannot be read.");
  // No message names a file.
  for (const t of ["{oops", "{}", '{"version":2}']) {
    await write(t);
    assert.doesNotMatch(await projectError(p), /\.\w+\b/);
  }
});
