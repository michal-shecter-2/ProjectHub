import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { readProjects } from "./excel.js";

test("Excel import preserves distinct rows, numeric names and blank optional fields", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("WEB");
  sheet.addRow(["שם פרויקט", "תחום", "נושא", "טכנולוגיה", "איש קשר", "תאריך"]);
  sheet.addRow([123, null, "תיאור\nבשתי שורות", "C#/nodejs", null, 2026]);
  sheet.addRow([123, "רפואי", "פרויקט אחר", "C++", null, 2024]);

  const rows = await readProjects(
    Buffer.from(await workbook.xlsx.writeBuffer()),
    new Map([["Web", 1]]),
  );
  assert.deepEqual(
    rows.map(({ rowNumber }) => rowNumber),
    [2, 3],
  );
  assert.deepEqual(
    rows.map(({ input }) => input.name),
    ["123", "123"],
  );
  assert.deepEqual(rows[0].input.tags, ["C#", "Node.js"]);
  assert.equal(rows[0].input.description, "תיאור\nבשתי שורות");
  assert.equal(rows[0].input.contact, null);
  assert.equal(rows[0].input.year, 2026);
});
