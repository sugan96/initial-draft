// Run: node --test app/storage/drive.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { accountEmail, DriveFolder, driveFromRecent, ForeignFilesError, listProjects, newProject, quote } from "./drive.ts";
import { HttpError, SignedOutError } from "./google.ts";
import { AlreadyExistsError, ConflictError, NotFoundError } from "./storage.ts";
import { createProject } from "../home/project.ts";

const FOLDER = "application/vnd.google-apps.folder";
const md5 = (s) => createHash("md5").update(s).digest("hex");

// In-memory stand-in for the Drive API v3: the calls drive.ts makes, with `q` filtering, `fields`, pages and failures.
function fakeDrive({ idPrefix = "id" } = {}) {
  let n = 0;
  let clock = Date.parse("2026-01-01T00:00:00Z");
  const files = new Map();
  const s = { files, calls: [], failures: [], token: "t1", pageLimit: 1000, uploads: [] };

  s.add = (meta, content) => {
    const t = clock++;
    const f = { id: `${idPrefix}${++n}`, parents: [], appProperties: {}, trashed: false, createdTime: t, ...meta, modifiedTime: new Date(t).toISOString() };
    if (f.mimeType !== FOLDER) Object.assign(f, { content: content ?? "", md5Checksum: md5(content ?? "") });
    files.set(f.id, f);
    return f;
  };
  s.setContent = (f, content) => Object.assign(f, { content, md5Checksum: md5(content), modifiedTime: new Date(clock++).toISOString() });
  s.byName = (name) => [...files.values()].find((f) => f.name === name);
  s.count = (label) => s.calls.filter((c) => c === label).length;

  const reply = (status, body) => new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), { status });
  const error = (status, reason) => reply(status, { error: { code: status, message: `${reason} raw`, errors: [{ domain: "global", reason, message: reason }] } });
  const pick = (f, fields) => Object.fromEntries(fields.split(",").filter((k) => f[k] !== undefined).map((k) => [k, f[k]]));

  const STR = String.raw`'((?:[^'\\]|\\.)*)'`;
  const unq = (v) => v.replace(/\\(.)/g, "$1");
  const clauses = [
    [new RegExp(`^${STR} in parents`), (m) => (f) => f.parents.includes(unq(m[1]))],
    [/^trashed = (true|false)/, (m) => (f) => f.trashed === (m[1] === "true")],
    [new RegExp(`^mimeType = ${STR}`), (m) => (f) => f.mimeType === unq(m[1])],
    [new RegExp(`^appProperties has \\{ key=${STR} and value=${STR} \\}`), (m) => (f) => f.appProperties[unq(m[1])] === unq(m[2])],
  ];
  function parse(q) {
    const tests = [];
    for (let rest = q; ; ) {
      const hit = clauses.find(([re]) => re.test(rest));
      if (!hit) throw new Error(`fake drive cannot parse: ${rest}`);
      const m = rest.match(hit[0]);
      tests.push(hit[1](m));
      rest = rest.slice(m[0].length);
      if (!rest) return (f) => tests.every((t) => t(f));
      assert.ok(rest.startsWith(" and "), `bad query: ${q}`);
      rest = rest.slice(5);
    }
  }

  function multipart(init) {
    const b = init.headers["Content-Type"].match(/boundary=(.+)$/)[1];
    const parts = init.body.split(`--${b}`).slice(1, 3).map((p) => {
      const [head, ...body] = p.replace(/^\r\n/, "").split("\r\n\r\n");
      return { type: head.replace("Content-Type: ", ""), body: body.join("\r\n\r\n").replace(/\r\n$/, "") };
    });
    assert.ok(init.body.endsWith(`--${b}--`));
    return { meta: JSON.parse(parts[0].body), type: parts[1].type, text: parts[1].body };
  }

  s.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const p = u.searchParams;
    if (u.pathname === "/drive/v3/about") {
      s.calls.push("about");
      if (init.headers?.Authorization !== `Bearer ${s.token}`) return error(401, "authError");
      const fail = s.failures.shift();
      if (fail) return error(...fail);
      assert.equal(u.searchParams.get("fields"), "user(emailAddress)");
      return reply(200, { user: { emailAddress: "writer@example.com" } });
    }
    const upload = u.pathname.startsWith("/upload/");
    const id = decodeURIComponent(u.pathname.split("/files/")[1] ?? "");
    const label =
      upload ? (id ? "update-media" : "upload")
      : method === "GET" ? (!id ? "list" : p.get("alt") === "media" ? "download" : "get")
      : method === "POST" ? "create" : "patch";
    s.calls.push(label);
    if (init.headers?.Authorization !== `Bearer ${s.token}`) return error(401, "authError");
    const fail = s.failures.shift();
    if (fail) return error(...fail);
    const f = id ? files.get(id) : undefined;
    if (id && !f) return error(404, "notFound");

    if (label === "list") {
      const fields = p.get("fields").match(/files\((.*)\)/)[1];
      assert.equal(p.get("orderBy"), "createdTime");
      const all = [...files.values()].filter(parse(p.get("q"))).sort((a, b) => a.createdTime - b.createdTime);
      const start = Number(p.get("pageToken") ?? 0);
      const size = Math.min(Number(p.get("pageSize")), s.pageLimit);
      const next = start + size < all.length ? String(start + size) : undefined;
      return reply(200, { files: all.slice(start, start + size).map((x) => pick(x, fields)), ...(next && { nextPageToken: next }) });
    }
    if (label === "get") return reply(200, pick(f, p.get("fields")));
    if (label === "download") return reply(200, f.content);
    if (label === "create") {
      const meta = JSON.parse(init.body);
      return reply(200, pick(s.add({ parents: ["root"], ...meta }), p.get("fields")));
    }
    if (label === "upload") {
      assert.equal(p.get("uploadType"), "multipart");
      const { meta, type, text } = multipart(init);
      s.uploads.push({ name: meta.name, metaType: meta.mimeType, type });
      return reply(200, pick(s.add(meta, text), p.get("fields")));
    }
    if (label === "update-media") {
      assert.equal(p.get("uploadType"), "media");
      s.uploads.push({ name: f.name, type: init.headers["Content-Type"] });
      return reply(200, pick(s.setContent(f, init.body), p.get("fields")));
    }
    const meta = JSON.parse(init.body);
    if (p.get("addParents")) f.parents = [...f.parents.filter((x) => x !== p.get("removeParents")), p.get("addParents")];
    Object.assign(f, meta, { modifiedTime: new Date(clock++).toISOString() }); // a rename changes the modified time, not the checksum
    return reply(200, pick(f, p.get("fields")));
  };
  return s;
}

// The token function the Drive code gets: keeps a token until Drive refuses it, then takes the fake's current one.
function setup(opts) {
  const fake = fakeDrive(opts);
  const waits = [];
  let have = fake.token;
  // Each call of `now` is 10 seconds later, so no listing counts as recent unless a test sets `clock.step`.
  const clock = { t: 0, step: 10_000 };
  const d = { fetch: fake.fetch, wait: async (ms) => void waits.push(ms), now: () => (clock.t += clock.step), token: async (rejected) => (rejected === undefined ? have : (have = fake.token)) };
  return { fake, d, waits, clock };
}

async function project(opts) {
  const s = setup(opts);
  s.p = await newProject(s.d, "Heist");
  return s;
}

const names = async (p, folder) => (await p.list(folder)).map((e) => e.name).sort();

test("newProject makes a marked folder with scripts and characters, and refuses a taken name in any case", async () => {
  const { fake, d, p } = await project();
  const root = fake.files.get(p.id);
  assert.deepEqual([root.name, root.mimeType, root.appProperties], ["Heist", FOLDER, { initialDraft: "project" }]);
  const kids = [...fake.files.values()].filter((f) => f.parents.includes(p.id)).map((f) => `${f.mimeType === FOLDER ? "folder" : "file"} ${f.name}`);
  assert.deepEqual(kids.sort(), ["folder characters", "folder scripts"]);
  assert.equal(p.kind, "drive");
  assert.equal(p.key, `drive:${p.id}`);
  await assert.rejects(newProject(d, "HEIST"), AlreadyExistsError);
});

test("createProject writes project.json and the first script with the right types", async () => {
  const { fake, d } = setup();
  const p = await createProject("Heist", (name) => newProject(d, name));
  assert.equal((await p.read("project.json")).text, '{"version":1,"paper":"a4"}\n');
  assert.deepEqual(await names(p, "scripts"), ["Heist.fountain"]);
  assert.deepEqual(fake.uploads, [
    { name: "project.json", metaType: "application/json", type: "application/json" },
    { name: "Heist.fountain", metaType: "text/plain", type: "text/plain" },
  ]);
  await p.create("characters/maya.md", "m");
  assert.deepEqual(fake.uploads.at(-1), { name: "maya.md", metaType: "text/markdown", type: "text/markdown" });
});

test("listProjects pages through marked folders and leaves out trashed and unmarked ones", async () => {
  const { fake, d } = setup();
  for (const name of ["A", "B", "C", "D", "E"]) await newProject(d, name);
  fake.add({ name: "Plain", mimeType: FOLDER, parents: ["root"] });
  fake.byName("C").trashed = true;
  fake.pageLimit = 2;
  const list = await listProjects(d);
  assert.deepEqual(list.map((x) => x.name), ["A", "B", "D", "E"]);
  assert.equal(typeof list[0].modified, "number");
  assert.equal(list[0].id, fake.byName("A").id);
});

test("write checks the version, and null overwrites and creates", async () => {
  const { p } = await project();
  const v1 = await p.write("scripts/Heist.fountain", "old", null);
  assert.equal(v1, md5("old"));
  assert.deepEqual(await p.read("scripts/Heist.fountain"), { text: "old", version: v1 });
  const v2 = await p.write("scripts/Heist.fountain", "new", v1);
  assert.equal(v2, md5("new"));
  await assert.rejects(p.write("scripts/Heist.fountain", "mine", v1), ConflictError);
  assert.equal((await p.read("scripts/Heist.fountain")).text, "new");
  await p.write("scripts/Heist.fountain", "mine", null);
  assert.equal((await p.read("scripts/Heist.fountain")).text, "mine");
});

test("a change made outside the app is a conflict; a rename alone is not", async () => {
  const { fake, p } = await project();
  const v = await p.write("scripts/Heist.fountain", "a", null);
  const f = fake.byName("Heist.fountain");
  fake.setContent(f, "a"); // same content again: same checksum
  assert.equal(await p.write("scripts/Heist.fountain", "b", v), md5("b"));
  fake.setContent(f, "theirs");
  await assert.rejects(p.write("scripts/Heist.fountain", "mine", md5("b")), ConflictError);
  const v3 = await p.rename("scripts/Heist.fountain", "scripts/Job.fountain");
  assert.equal(v3, md5("theirs"));
  assert.equal(await p.write("scripts/Job.fountain", "mine", v3), md5("mine"));
});

test("list gives name, version and modified time; folders are left out; a missing folder is empty; pages are joined", async () => {
  const { fake, p } = await project();
  assert.deepEqual(await p.list("scripts"), []);
  assert.deepEqual(await p.list("locations"), []);
  assert.deepEqual(await p.list(""), []);
  fake.pageLimit = 2;
  for (const n of ["A", "B", "C", "D", "E"]) await p.create(`scripts/${n}.fountain`, n);
  const list = await p.list("scripts");
  assert.deepEqual(list.map((e) => e.name), ["A.fountain", "B.fountain", "C.fountain", "D.fountain", "E.fountain"]);
  assert.equal(list[0].version, md5("A"));
  assert.equal(list[0].modified, Date.parse(fake.byName("A.fountain").modifiedTime));
});

test("missing files throw NotFoundError", async () => {
  const { p } = await project();
  await assert.rejects(p.read("project.json"), NotFoundError);
  await assert.rejects(p.read("locations/x.md"), NotFoundError);
  await assert.rejects(p.remove("scripts/A.fountain"), NotFoundError);
  await assert.rejects(p.write("scripts/A.fountain", "x", "1"), NotFoundError);
  await assert.rejects(p.rename("scripts/A.fountain", "scripts/B.fountain"), NotFoundError);
});

test("create fails when the path is taken, in any case, and makes missing folders", async () => {
  const { fake, p } = await project();
  await p.create("characters/maya.md", "a");
  await assert.rejects(p.create("characters/maya.md", "b"), AlreadyExistsError);
  await assert.rejects(p.create("characters/MAYA.md", "b"), AlreadyExistsError);
  assert.equal((await p.read("characters/maya.md")).text, "a");
  await p.create("locations/bank.md", "vault");
  const folder = fake.byName("locations");
  assert.deepEqual([folder.mimeType, folder.parents], [FOLDER, [p.id]]);
  assert.equal((await p.read("locations/bank.md")).text, "vault");
});

test("two creates at once in a missing folder make the folder once", async () => {
  const { fake, p } = await project();
  await Promise.all([p.create("locations/bank.md", "a"), p.create("locations/street.md", "b")]);
  assert.equal([...fake.files.values()].filter((f) => f.name === "locations").length, 1);
  assert.deepEqual(await names(p, "locations"), ["bank.md", "street.md"]);
});

test("rename is one metadata update, refuses a taken name in any case, and allows a change of case", async () => {
  const { fake, p } = await project();
  await p.write("scripts/Heist.fountain", "text", null);
  await p.write("scripts/Other.fountain", "other", null);
  await assert.rejects(p.rename("scripts/Heist.fountain", "scripts/OTHER.fountain"), AlreadyExistsError);
  fake.calls.length = 0;
  const v = await p.rename("scripts/Heist.fountain", "scripts/Job.fountain");
  assert.deepEqual(fake.calls, ["get", "list", "patch"]);
  assert.deepEqual(await names(p, "scripts"), ["Job.fountain", "Other.fountain"]);
  assert.deepEqual(await p.read("scripts/Job.fountain"), { text: "text", version: v });
  await p.rename("scripts/Job.fountain", "scripts/job.fountain");
  assert.deepEqual(await names(p, "scripts"), ["Other.fountain", "job.fountain"]);
});

test("rename to another folder moves the file", async () => {
  const { fake, p } = await project();
  await p.write("scripts/Draft.fountain", "d", null);
  await p.rename("scripts/Draft.fountain", "archive/Draft.fountain");
  assert.deepEqual(await names(p, "scripts"), []);
  assert.deepEqual(fake.byName("Draft.fountain").parents, [fake.byName("archive").id]);
  assert.equal((await p.read("archive/Draft.fountain")).text, "d");
});

test("remove moves the file to the trash and forgets it", async () => {
  const { fake, p } = await project();
  await p.write("scripts/Heist.fountain", "text", null);
  await p.remove("scripts/Heist.fountain");
  const f = fake.byName("Heist.fountain");
  assert.equal(f.trashed, true);
  assert.equal(f.content, "text");
  assert.deepEqual(await p.list("scripts"), []);
  await assert.rejects(p.read("scripts/Heist.fountain"), NotFoundError);
  await p.create("scripts/Heist.fountain", "again");
  assert.equal((await p.read("scripts/Heist.fountain")).text, "again");
});

test("names with quotes and backslashes, and ids that need escaping in a query", async () => {
  assert.equal(quote(String.raw`it's a \ test`), String.raw`'it\'s a \\ test'`);
  const { p } = await project({ idPrefix: "a'b" }); // real ids are letters, digits, - and _; a quote tests the query escaping
  const name = String.raw`It's "a" \ job.fountain`;
  await p.create(`scripts/${name}`, "x");
  assert.deepEqual(await names(p, "scripts"), [name]);
  assert.equal((await p.read(`scripts/${name}`)).text, "x");
  await p.rename(`scripts/${name}`, String.raw`scripts/Back\slash's.fountain`);
  assert.deepEqual(await names(p, "scripts"), [String.raw`Back\slash's.fountain`]);
});

test("an empty file is uploaded with content and has a checksum", async () => {
  const { fake, p } = await project();
  const v = await p.create("scripts/Empty.fountain", "");
  assert.equal(v, md5(""));
  assert.equal(fake.uploads.at(-1).name, "Empty.fountain");
  assert.deepEqual(await p.read("scripts/Empty.fountain"), { text: "", version: v });
});

test("a file with no checksum uses its modified time as the version and still shows conflicts", async () => {
  const { fake, p } = await project();
  await p.write("scripts/Heist.fountain", "a", null);
  const f = fake.byName("Heist.fountain");
  delete f.md5Checksum;
  const { version } = await p.read("scripts/Heist.fountain");
  assert.equal(version, `t${f.modifiedTime}`);
  f.modifiedTime = "2027-01-01T00:00:00.000Z";
  await assert.rejects(p.write("scripts/Heist.fountain", "b", version), ConflictError);
});

test("round trips: a cold read lists each folder, a warm read is one get and one download", async () => {
  const { fake, d, p } = await project();
  await p.write("scripts/Heist.fountain", "text", null);
  const cold = new DriveFolder(d, p.id, "Heist");
  fake.calls.length = 0;
  await cold.read("scripts/Heist.fountain");
  assert.deepEqual(fake.calls, ["list", "list", "download"]);
  fake.calls.length = 0;
  await cold.read("scripts/Heist.fountain");
  assert.deepEqual(fake.calls, ["get", "download"]);
  fake.calls.length = 0;
  await cold.write("scripts/Heist.fountain", "new", md5("text"));
  assert.deepEqual(fake.calls, ["get", "update-media"]);
  fake.calls.length = 0;
  await cold.list("scripts");
  assert.deepEqual(fake.calls, ["list"]);
});

test("a file renamed, trashed or deleted outside the app is looked up again", async () => {
  const { fake, p } = await project();
  await p.write("scripts/A.fountain", "a", null);
  await p.write("scripts/B.fountain", "b", null);
  await p.write("scripts/C.fountain", "c", null);
  await p.list("scripts");
  fake.byName("A.fountain").name = "Renamed.fountain";
  fake.byName("B.fountain").trashed = true;
  fake.files.delete(fake.byName("C.fountain").id);
  // The first new listing also drops B and C from the cache, so they go straight to a listing.
  for (const [n, calls] of [["A", ["get", "list"]], ["B", ["list"]], ["C", ["list"]]]) {
    fake.calls.length = 0;
    await assert.rejects(p.read(`scripts/${n}.fountain`), NotFoundError);
    assert.deepEqual(fake.calls, calls);
  }
  // Each case on its own, with a warm cache: one get finds the change, one listing confirms it.
  for (const [n, change] of [["D", (f) => (f.name = "Gone.fountain")], ["E", (f) => (f.trashed = true)], ["F", (f) => fake.files.delete(f.id)]]) {
    await p.write(`scripts/${n}.fountain`, n, null);
    await p.list("scripts");
    change(fake.byName(`${n}.fountain`));
    fake.calls.length = 0;
    await assert.rejects(p.read(`scripts/${n}.fountain`), NotFoundError);
    assert.deepEqual(fake.calls, ["get", "list"]);
  }
  assert.equal((await p.read("scripts/Renamed.fountain")).text, "a");
  // A file with the same name made since: the new listing finds it.
  fake.add({ name: "C.fountain", mimeType: "text/plain", parents: [fake.byName("scripts").id] }, "new c");
  assert.equal((await p.read("scripts/C.fountain")).text, "new c");
});

test("duplicate names made outside the app: an exact match wins, then the oldest", async () => {
  const { fake, p } = await project();
  const scripts = fake.byName("scripts").id;
  fake.add({ name: "heist.fountain", mimeType: "text/plain", parents: [scripts] }, "lower");
  fake.add({ name: "Heist.fountain", mimeType: "text/plain", parents: [scripts] }, "first");
  fake.add({ name: "Heist.fountain", mimeType: "text/plain", parents: [scripts] }, "second");
  assert.equal((await p.read("scripts/Heist.fountain")).text, "first");
  assert.equal((await p.read("scripts/heist.fountain")).text, "lower");
  assert.equal((await p.read("scripts/HEIST.fountain")).text, "lower");
});

test("a 401 gets a new token and tries once more; a second 401 is SignedOutError", async () => {
  const { fake, d, p } = await project();
  await p.write("scripts/Heist.fountain", "a", null);
  fake.token = "t2";
  assert.equal((await p.read("scripts/Heist.fountain")).text, "a");
  fake.token = "t3";
  const stuck = { ...d, token: async () => "t2" };
  await assert.rejects(new DriveFolder(stuck, p.id, "Heist").list("scripts"), SignedOutError);
  const out = { ...d, token: async (rejected) => (rejected ? Promise.reject(new SignedOutError()) : "t2") };
  await assert.rejects(new DriveFolder(out, p.id, "Heist").list("scripts"), SignedOutError);
});

test("429, 5xx and a rate-limit 403 are tried again with backoff, up to 3 times", async () => {
  const { fake, p, waits } = await project();
  await p.write("scripts/Heist.fountain", "a", null);
  fake.failures.push([429, "rateLimitExceeded"], [500, "backendError"], [403, "userRateLimitExceeded"]);
  assert.equal((await p.read("scripts/Heist.fountain")).text, "a");
  assert.equal(waits.length, 3);
  waits.forEach((ms, i) => assert.ok(ms >= 1000 * 2 ** i && ms < 1000 * 2 ** i + 1000, `wait ${i} was ${ms}`));
  waits.length = 0;
  fake.failures.push([503, "backendError"], [503, "backendError"], [503, "backendError"], [503, "backendError"]);
  await assert.rejects(p.list("scripts"), (e) => e instanceof HttpError && e.status === 503 && e.message === "Google Drive is busy. Try again in a minute.");
  assert.equal(waits.length, 3);
});

test("other errors are not tried again and give a short message with the status", async () => {
  const { fake, p, waits } = await project();
  fake.failures.push([403, "insufficientFilePermissions"]);
  await assert.rejects(p.list("scripts"), (e) => e instanceof HttpError && e.status === 403 && e.reason === "insufficientFilePermissions" && !e.message.includes("{"));
  fake.failures.push([403, "storageQuotaExceeded"]);
  await assert.rejects(p.create("scripts/A.fountain", "a"), (e) => e.message === "Your Google Drive is full.");
  fake.failures.push([400, "badRequest"]);
  await assert.rejects(p.list("scripts"), (e) => e instanceof HttpError && e.status === 400);
  assert.equal(waits.length, 0);
});

test("a project from the recent list keeps its key and folder id", async () => {
  const { d, p } = await project();
  await p.write("project.json", "{}", null);
  const again = driveFromRecent(d, { key: p.key, kind: "drive", name: "Heist", openedAt: 1, ref: p.id });
  assert.equal(again.key, p.key);
  assert.equal((await again.read("project.json")).text, "{}");
});

test("a read right after a listing of its folder skips files.get; a later read and every write check again", async () => {
  const s = await project();
  const { fake, p, clock } = s;
  await p.write("scripts/Heist.fountain", "text", null);
  clock.step = 0;
  fake.calls.length = 0;
  await p.list("scripts");
  assert.deepEqual(await p.read("scripts/Heist.fountain"), { text: "text", version: md5("text") });
  assert.deepEqual(fake.calls, ["list", "download"]);
  fake.calls.length = 0;
  await p.write("scripts/Heist.fountain", "new", md5("text"));
  assert.deepEqual(fake.calls, ["get", "update-media"]);
  clock.t += 3000;
  fake.calls.length = 0;
  await p.read("scripts/Heist.fountain");
  assert.deepEqual(fake.calls, ["get", "download"]);
});

test("at most 4 requests are in flight at once", async () => {
  const { fake, d, p } = await project();
  for (const n of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]) await p.create(`scripts/${n}.fountain`, n);
  let active = 0;
  let peak = 0;
  const slow = { ...d, fetch: async (url, init) => {
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return fake.fetch(url, init);
  } };
  const cold = new DriveFolder(slow, p.id, "Heist");
  const files = await cold.list("scripts");
  const texts = await Promise.all(files.map((f) => cold.read(`scripts/${f.name}`).then((r) => r.text)));
  assert.deepEqual(texts, ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]);
  assert.equal(peak, 4);
});

test("a new project is made with no listing of the folders it just made", async () => {
  const { fake, d, clock } = setup();
  clock.step = 0;
  await createProject("Heist", (name) => newProject(d, name));
  assert.deepEqual(fake.calls, ["list", "create", "create", "create", "upload", "upload"]);
});

test("accountEmail gives the account email, or null when the request fails", async () => {
  const { fake, d } = setup();
  assert.equal(await accountEmail(d), "writer@example.com");
  fake.failures.push([403, "insufficientPermissions"]);
  assert.equal(await accountEmail(d), null);
  assert.equal(await accountEmail({ ...d, token: async () => Promise.reject(new Error("offline")) }), null);
});

test("delete moves the project folder to the trash in one request, so it leaves the project list", async () => {
  const { fake, d, p } = await project();
  await p.write("scripts/Heist.fountain", "a", null);
  fake.calls.length = 0;
  await p.delete();
  assert.deepEqual(fake.calls, ["patch"]);
  assert.equal(fake.files.get(p.id).trashed, true);
  assert.deepEqual(await listProjects(d), []);
});

test("delete of a folder with files added outside the app is ForeignFilesError with a link, and trashes nothing", async () => {
  const { fake, p, waits } = await project();
  // The real answer said "write access to the child file"; Google's guide lists appNotAuthorizedToFile.
  for (const reason of ["appNotAuthorizedToFile", "appNotAuthorizedToChild"]) {
    fake.failures.push([403, reason]);
    await assert.rejects(p.delete(), (e) => e instanceof ForeignFilesError && e.url === `https://drive.google.com/drive/folders/${p.id}` && e.message.includes("Nothing was deleted."));
  }
  assert.equal(fake.files.get(p.id).trashed, false);
  assert.equal(waits.length, 0);
});

test("delete: a rate-limit 403 is tried again and never shows as files added outside the app", async () => {
  const { fake, p, waits } = await project();
  fake.failures.push([403, "rateLimitExceeded"]);
  await p.delete();
  assert.equal(waits.length, 1);
  assert.equal(fake.files.get(p.id).trashed, true);
  const other = await project();
  other.fake.failures.push(...Array(4).fill([403, "userRateLimitExceeded"]));
  await assert.rejects(other.p.delete(), (e) => !(e instanceof ForeignFilesError) && e.message === "Google Drive is busy. Try again in a minute.");
  assert.equal(other.fake.files.get(other.p.id).trashed, false);
  fake.failures.push([403, "insufficientFilePermissions"]);
  await assert.rejects(p.delete(), (e) => e instanceof HttpError && !(e instanceof ForeignFilesError));
});

test("delete of a folder that is gone is NotFoundError", async () => {
  const { d } = setup();
  await assert.rejects(new DriveFolder(d, "nope", "Heist").delete(), NotFoundError);
});
