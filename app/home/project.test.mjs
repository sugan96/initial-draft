// Run: node --test app/home/project.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProject, nameError, openProject, writePaper } from "./project.ts";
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
  assert.equal(await openProject(p), "a4");
  await writePaper(p, "letter");
  assert.equal(p.files.get("project.json"), '{"version":1,"paper":"letter"}\n');
  assert.equal(await openProject(p), "letter");
  await assert.rejects(createProject("Heist", make), /"Heist" already exists in this folder/);
  await assert.rejects(createProject("a/b", make), /can't contain/);
});

test("openProject refuses folders that are not projects, naming no file", async () => {
  const p = project();
  const refused = (message) => assert.rejects(openProject(p), (e) => e.message === message && !/\.\w+\b/.test(e.message));
  await refused("Not a project folder.");
  const write = (t) => p.write("project.json", t, null);
  await write("{oops");
  await refused("The project settings are damaged and cannot be read.");
  await write("null");
  await refused("The project settings are damaged and cannot be read.");
  await write('{"version":2}');
  await refused("Made by a newer version of the app. Reload to update.");
  await write("{}");
  await refused("The project settings are damaged and cannot be read.");
  await write('{"version":1}');
  assert.equal(await openProject(p), "a4");
});

test("forgetProject removes the project from the recent list and deletes its drafts", async () => {
  const { install } = await import("../storage/fake-indexeddb.mjs");
  install();
  const { touchRecent, listRecent } = await import("../storage/recent.ts");
  const { putDraft, findDraft } = await import("../project/drafts.ts");
  const { forgetProject } = await import("./project.ts");
  await touchRecent({ key: "drive:abc", kind: "drive", name: "Heist", ref: "abc" });
  await touchRecent({ key: "k2", kind: "local", name: "Other", ref: "handle" });
  await putDraft("drive:abc", "scripts/Heist.fountain", "text", "v1");
  await putDraft("k2", "scripts/Other.fountain", "text", "v1");
  await forgetProject("drive:abc");
  assert.deepEqual((await listRecent()).map((r) => r.key), ["k2"]);
  assert.equal(await findDraft("drive:abc", "scripts/Heist.fountain"), null);
  assert.equal((await findDraft("k2", "scripts/Other.fountain")).text, "text");
});
