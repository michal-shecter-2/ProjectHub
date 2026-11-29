import "dotenv/config";
import { createHash } from "node:crypto";
import { text } from "node:stream/consumers";
import { readFile, stat } from "node:fs/promises";
import argon2 from "argon2";
import { audit, connect, query, transaction } from "./db.js";
import { password, username } from "./auth.js";
import { readProjects, sheetCategories } from "./excel.js";
import { writeProject } from "./projects.js";

async function main() {
  const [command, value, actor, ...options] = process.argv.slice(2);
  if (command === "import" && value && actor === "--preview") {
    const data = await loadFile(value);
    const rows = await readProjects(
      data,
      new Map(
        [...sheetCategories.values()].map((name, index) => [name, index + 1]),
      ),
    );
    console.table(
      rows.map(({ sheet, rowNumber, input }) => ({
        sheet,
        row: rowNumber,
        project: input.name,
        year: input.year,
        tags: input.tags.join(", "),
      })),
    );
    console.log(`${rows.length} רשומות מוכנות לייבוא`);
    return;
  }
  const pool = await connect();
  try {
    if (command === "setup") {
      await pool.request().batch(await readFile("database/schema.sql", "utf8"));
      console.log("סכמת בסיס הנתונים מוכנה");
    } else if (command === "admin") {
      const name = username.parse(value);
      const plain = password.safeParse(
        (await text(process.stdin)).replace(/\r?\n$/, ""),
      );
      if (!plain.success)
        throw new Error("יש להזין סיסמה באורך 12–128 תווים דרך stdin.");
      const passwordHash = await argon2.hash(plain.data);
      const result = await query(
        pool,
        `INSERT dbo.Users(username,passwordHash,role)
        SELECT @name,@passwordHash,'Admin' WHERE NOT EXISTS (SELECT 1 FROM dbo.Users WITH (UPDLOCK,HOLDLOCK));`,
        { name, passwordHash },
      );
      if (!result.rowsAffected[0])
        throw new Error(
          "כבר קיימים משתמשים. משתמשים נוספים יוצרים דרך מסך הניהול.",
        );
      console.log("מנהל ראשוני נוצר");
    } else if (
      command === "import" &&
      value &&
      actor &&
      options.includes("--confirm")
    ) {
      const data = await loadFile(value);
      const hash = createHash("sha256").update(data).digest("hex");
      const { recordset: categories } = await query<{
        name: string;
        id: number;
      }>(pool, "SELECT name,id FROM dbo.Categories");
      const rows = await readProjects(
        data,
        new Map(categories.map(({ name, id }) => [name, id])),
      );
      const count = await transaction(pool, async (tx) => {
        const {
          recordset: [user],
        } = await query<{ id: number }>(
          tx,
          "SELECT id FROM dbo.Users WHERE username=@actor AND active=1 AND role='Admin'",
          { actor },
        );
        if (!user) throw new Error("נדרש שם משתמש של מנהל פעיל");
        const result = await query(
          tx,
          `INSERT dbo.ImportFiles(hash)
          SELECT @hash WHERE NOT EXISTS (SELECT 1 FROM dbo.ImportFiles WITH (UPDLOCK,HOLDLOCK) WHERE hash=@hash)`,
          { hash },
        );
        if (!result.rowsAffected[0]) return 0;
        for (const { input, sheet, rowNumber } of rows) {
          const projectId = await writeProject(tx, input, user.id);
          await query(
            tx,
            "INSERT dbo.ImportRows(fileHash,sheet,rowNumber,projectId) VALUES (@hash,@sheet,@rowNumber,@projectId)",
            {
              hash,
              sheet,
              rowNumber,
              projectId,
            },
          );
        }
        await audit(tx, user.id, "excel.import", null);
        return rows.length;
      });
      console.log(count ? `יובאו ${count} פרויקטים` : "הקובץ כבר יובא");
    } else {
      throw new Error(
        "Usage: setup | admin <username> | import <file.xlsx> --preview | import <file.xlsx> <admin> --confirm",
      );
    }
  } finally {
    await pool.close();
  }
}

async function loadFile(file: string) {
  if (
    !file.toLowerCase().endsWith(".xlsx") ||
    (await stat(file)).size > 5 * 1024 * 1024
  ) {
    throw new Error("יש לבחור קובץ xlsx עד 5MB");
  }
  return readFile(file);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
