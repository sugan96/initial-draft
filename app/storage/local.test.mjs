// Run: node --test app/storage/local.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { LocalFolder } from "./local.ts";
import { AlreadyExistsError, ConflictError, NotFoundError } from "./storage.ts";

let clock = 1000;
const error = (name) => Object.assign(new Error(name), { name });

// In-memory stand-in for FileSystemDirectoryHandle. Names match without regard to case, as on macOS and Windows.
function dir(name = "Heist") {
  const entries = new Map(); // lower-case name -> handle
  const self = {
    kind: "directory",
    name,
    entries,
    async getDirectoryHandle(n, opts) {
      const e = entries.get(n.toLowerCase());
      if (e?.kind === "file") throw error("TypeMismatchError");
      if (e) return e;
      if (!opts?.create) throw error("NotFoundError");
      const d = dir(n);
      entries.set(n.toLowerCase(), d);
      return d;
    },
    async getFileHandle(n, opts) {
      const e = entries.get(n.toLowerCase());
      if (e?.kind === "directory") throw error("TypeMismatchError");
      if (e) return e;
      if (!opts?.create) throw error("NotFoundError");
      const f = file(n);
      entries.set(n.toLowerCase(), f);
      return f;
    },
    async removeEntry(n) {
      if (!entries.delete(n.toLowerCase())) throw error("NotFoundError");
    },
    async *values() {
      yield* entries.values();
    },
  };
  return self;
}

function file(name, text = "") {
  const f = { text, lastModified: clock++ };
  return {
    kind: "file",
    name,
    f,
    async getFile() { return { text: async () => f.text, lastModified: f.lastModified }; },
    async createWritable() {
      let buf = "";
      return { write: async (t) => { buf += t; }, close: async () => { f.text = buf; f.lastModified = clock++; } };
    },
  };
}

const project = () => new LocalFolder(dir(), "k1");
const names = async (p, folder) => (await p.list(folder)).map((e) => e.name).sort();

test("write checks the version, and null overwrites and creates", async () => {
  const p = project();
  const v1 = await p.write("scripts/Heist.fountain", "old", null);
  const { text, version } = await p.read("scripts/Heist.fountain");
  assert.equal(text, "old");
  assert.equal(version, v1);
  const v2 = await p.write("scripts/Heist.fountain", "new", v1);
  assert.notEqual(v2, v1);
  await assert.rejects(p.write("scripts/Heist.fountain", "mine", v1), ConflictError);
  assert.equal((await p.read("scripts/Heist.fountain")).text, "new");
  await p.write("scripts/Heist.fountain", "mine", null);
  assert.equal((await p.read("scripts/Heist.fountain")).text, "mine");
});

test("list gives name, version and modified time; a missing folder is empty", async () => {
  const p = project();
  assert.deepEqual(await p.list("scripts"), []);
  const v = await p.write("scripts/A.fountain", "a", null);
  await p.write("characters/maya.md", "m", null);
  const [entry] = await p.list("scripts");
  assert.equal(entry.name, "A.fountain");
  assert.equal(entry.version, v);
  assert.equal(entry.modified, Number(v));
  assert.deepEqual(await names(p, ""), []); // folders are not listed
});

test("missing files throw NotFoundError", async () => {
  const p = project();
  await assert.rejects(p.read("project.json"), NotFoundError);
  await assert.rejects(p.remove("scripts/A.fountain"), NotFoundError);
  await assert.rejects(p.write("scripts/A.fountain", "x", "1"), NotFoundError);
});

test("create fails when the path is taken, in any case", async () => {
  const p = project();
  await p.create("characters/maya.md", "a");
  await assert.rejects(p.create("characters/maya.md", "b"), AlreadyExistsError);
  await assert.rejects(p.create("characters/MAYA.md", "b"), AlreadyExistsError);
  assert.equal((await p.read("characters/maya.md")).text, "a");
});

test("rename moves the text and refuses a taken name", async () => {
  const p = project();
  await p.write("scripts/Heist.fountain", "text", null);
  await p.write("scripts/Other.fountain", "other", null);
  await assert.rejects(p.rename("scripts/Heist.fountain", "scripts/Other.fountain"), AlreadyExistsError);
  const v = await p.rename("scripts/Heist.fountain", "scripts/Job.fountain");
  assert.deepEqual(await names(p, "scripts"), ["Job.fountain", "Other.fountain"]);
  assert.deepEqual(await p.read("scripts/Job.fountain"), { text: "text", version: v });
});

test("newFolder makes the project folder with scripts and characters, and refuses a taken name", async () => {
  const parent = dir("Writing");
  const folder = await new LocalFolder(parent, "k0").newFolder("Heist");
  assert.equal(folder.name, "Heist");
  assert.notEqual(folder.key, "k0");
  const made = parent.entries.get("heist");
  assert.deepEqual([...made.entries.values()].map((e) => `${e.kind} ${e.name}`), ["directory scripts", "directory characters"]);
  await assert.rejects(new LocalFolder(parent, "k0").newFolder("HEIST"), AlreadyExistsError);
  await parent.getFileHandle("notes", { create: true });
  await assert.rejects(new LocalFolder(parent, "k0").newFolder("notes"), AlreadyExistsError);
});

test("rename of case only goes through a temporary name and keeps the text", async () => {
  const p = project();
  await p.write("scripts/Heist.fountain", "text", null);
  await p.rename("scripts/Heist.fountain", "scripts/heist.fountain");
  assert.deepEqual(await names(p, "scripts"), ["heist.fountain"]);
  assert.equal((await p.read("scripts/heist.fountain")).text, "text");
});
