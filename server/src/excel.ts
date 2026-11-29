import ExcelJS from "exceljs";
import { canonicalTag, projectInput, type ProjectInput } from "./input.js";

export const sheetCategories = new Map([
  ["desktop", "Desktop"],
  ["web", "Web"],
  ["devops", "DevOps"],
  ["פרויקטים", "פרויקטים"],
]);
const headers = ["שם פרויקט", "תחום", "נושא", "טכנולוגיה", "איש קשר", "תאריך"];

export async function readProjects(
  file: Buffer,
  categories: Map<string, number>,
) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(file).buffer);
  const rows: { sheet: string; rowNumber: number; input: ProjectInput }[] = [];
  for (const sheet of workbook.worksheets) {
    const category = sheetCategories.get(sheet.name.trim().toLowerCase());
    const categoryId = category ? categories.get(category) : undefined;
    if (
      !categoryId ||
      !headers.every(
        (header, index) =>
          sheet
            .getRow(1)
            .getCell(index + 1)
            .text.trim() === header,
      )
    ) {
      throw new Error(`גיליון או כותרות לא מוכרים: ${sheet.name}`);
    }
    sheet.eachRow((row, index) => {
      if (index === 1) return;
      const cells = headers.map((_, column) => row.getCell(column + 1));
      if (cells.some((cell) => cell.type === ExcelJS.ValueType.Formula)) {
        throw new Error(`נוסחה בגיליון ${sheet.name}, שורה ${index}`);
      }
      const [name, domain, description, technologies, contact, rawYear] =
        cells.map((cell) => cell.text.trim());
      if (
        ![name, domain, description, technologies, contact, rawYear].some(
          Boolean,
        )
      )
        return;
      const tags = [...(technologies?.split(/[,/\n]+/u) ?? []), domain]
        .filter((tag) => tag?.trim())
        .map(canonicalTag);
      const parsed = projectInput.safeParse({
        name,
        categoryId,
        domain,
        description,
        technologies,
        contact,
        year: rawYear ? Number(rawYear) : null,
        tags,
      });
      if (!parsed.success)
        throw new Error(
          `ערכים לא תקינים בגיליון ${sheet.name}, שורה ${index}: ${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")}`,
        );
      rows.push({ sheet: sheet.name, rowNumber: index, input: parsed.data });
      if (rows.length > 2000) throw new Error("ניתן לייבא עד 2,000 רשומות");
    });
  }
  if (!rows.length) throw new Error("הקובץ אינו מכיל רשומות");
  return rows;
}
