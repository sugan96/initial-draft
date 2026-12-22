// Run: node --test app/legal/operator.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as operator from "./operator.ts";

// The legal pages must never ship with a placeholder (docs/0012-legal-pages.md decision 3).
test("every operator detail is filled in", () => {
  const names = ["OPERATOR_NAME", "CONTACT_EMAIL", "OPERATOR_COUNTRY", "EFFECTIVE_DATE"];
  for (const name of names) {
    const value = operator[name];
    assert.ok(value?.trim(), `${name} is empty`);
    assert.doesNotMatch(value, /^[A-Z][A-Z_ ]*$/, `${name} is still a placeholder`);
  }
  assert.match(operator.CONTACT_EMAIL, /^[^@\s]+@[^@\s]+\.[^@\s]+$/);
});
