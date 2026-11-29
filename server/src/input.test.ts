import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalTag, escapeLike, projectInput } from "./input.js";

test("known aliases preserve meaningful punctuation", () => {
  assert.equal(canonicalTag(" C  Sharp "), "C#");
  assert.equal(canonicalTag("בטחוני"), "ביטחוני");
  assert.equal(canonicalTag("C++"), "C++");
  assert.equal(canonicalTag("SQL Server"), "SQL Server");
});

test("LIKE search escapes user wildcards", () => {
  assert.equal(escapeLike("a_%[~"), "a~_~%~[~~");
});

test("projects accept missing optional fields and 2026", () => {
  const project = projectInput.parse({
    name: "Project",
    categoryId: 1,
    year: 2026,
  });
  assert.equal(project.year, 2026);
  assert.equal(project.contact, null);
  assert.deepEqual(project.tags, []);
});
