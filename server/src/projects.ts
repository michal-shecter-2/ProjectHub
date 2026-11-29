import type sql from "mssql";
import { Router } from "express";
import { z } from "zod";
import { audit, HttpError, query, transaction } from "./db.js";
import {
  canonicalTag,
  escapeLike,
  id,
  projectInput,
  version,
  year,
  type ProjectInput,
} from "./input.js";
import { permit } from "./auth.js";

const filter = z.object({
  search: z.string().trim().max(250).default(""),
  categoryId: id.optional(),
  year: z.coerce.number().pipe(year).optional(),
  tags: z
    .string()
    .max(1100)
    .optional()
    .transform((value) =>
      value ? [...new Set(value.split(",").map((tag) => id.parse(tag)))] : [],
    ),
  mode: z.enum(["all", "any"]).default("all"),
  archived: z.enum(["true", "false"]).default("false"),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});

const projection = `p.id,p.name,p.categoryId,p.domain,p.description,p.technologies,p.contact,
  p.year,p.archived,p.updatedAt,CONVERT(varchar(16), CONVERT(binary(8), p.version), 2) AS version,c.name AS category,
  (SELECT t.id,t.name FROM dbo.ProjectTags pt JOIN dbo.Tags t ON t.id=pt.tagId
   WHERE pt.projectId=p.id ORDER BY t.name FOR JSON PATH) AS tags`;

type Tag = { id: number; name: string };
type ProjectRow = Omit<ProjectInput, "tags"> & {
  id: number;
  category: string;
  version: string;
  archived: boolean;
  updatedAt: Date;
  tags: string | null;
};

function present(row: ProjectRow) {
  return { ...row, tags: JSON.parse(row.tags ?? "[]") as Tag[] };
}

export async function writeProject(
  tx: sql.Transaction,
  input: ProjectInput,
  actor: number,
  existing?: { id: number; version: Buffer },
) {
  const { tags, ...fields } = input;
  const category = await query(
    tx,
    "SELECT id FROM dbo.Categories WHERE id=@categoryId",
    fields,
  );
  if (!category.recordset.length)
    throw new HttpError(400, "הקטגוריה אינה קיימת");
  const result = existing
    ? await query<{ id: number }>(
        tx,
        `UPDATE dbo.Projects
        SET name=@name, categoryId=@categoryId, domain=@domain, description=@description,
          technologies=@technologies, contact=@contact, year=@year, updatedAt=SYSUTCDATETIME()
        OUTPUT inserted.id WHERE id=@id AND version=@version AND archived=0`,
        { ...fields, ...existing },
      )
    : await query<{ id: number }>(
        tx,
        `INSERT dbo.Projects(name,categoryId,domain,description,technologies,contact,year)
        OUTPUT inserted.id VALUES (@name,@categoryId,@domain,@description,@technologies,@contact,@year)`,
        fields,
      );
  const projectId = result.recordset[0]?.id;
  if (!projectId)
    throw new HttpError(409, "הפרויקט השתנה. יש לפתוח אותו מחדש לפני השמירה.");

  const unique = new Map(
    tags.map((tag) => {
      const name = canonicalTag(tag);
      return [name.toLowerCase(), name] as const;
    }),
  );
  await query(tx, "DELETE FROM dbo.ProjectTags WHERE projectId=@projectId", {
    projectId,
  });
  for (const normalized of [...unique.keys()].sort()) {
    const name = unique.get(normalized)!;
    await query(
      tx,
      `DECLARE @tagId int;
      SELECT @tagId=id FROM dbo.Tags WITH (UPDLOCK,HOLDLOCK) WHERE normalized=@normalized;
      IF @tagId IS NULL
      BEGIN
        INSERT dbo.Tags(name,normalized) VALUES (@name,@normalized);
        SET @tagId=SCOPE_IDENTITY();
      END;
      INSERT dbo.ProjectTags(projectId,tagId) VALUES (@projectId,@tagId);`,
      { name, normalized, projectId },
    );
  }
  await audit(
    tx,
    actor,
    existing ? "project.edit" : "project.create",
    projectId,
  );
  return projectId;
}

export function projects(pool: sql.ConnectionPool) {
  const routes = Router();

  routes.get("/catalog", permit("Viewer"), async (_req, res) => {
    const result = await query(
      pool,
      `
      SELECT id,name FROM dbo.Categories ORDER BY name;
      SELECT id,name FROM dbo.Tags ORDER BY name;`,
    );
    const [categories, tags] = result.recordsets as unknown as Tag[][];
    res.json({ categories, tags });
  });

  routes.get("/projects", permit("Viewer"), async (req, res) => {
    const input = filter.parse(req.query);
    if (input.archived === "true" && req.user!.role !== "Admin")
      throw new HttpError(403, "אין הרשאה");
    const params: Record<string, string | number | boolean> = {
      offset: (input.page - 1) * 25,
      archived: input.archived === "true",
    };
    const conditions = ["p.archived=@archived"];
    if (input.categoryId) {
      conditions.push("p.categoryId=@categoryId");
      params.categoryId = input.categoryId;
    }
    if (input.year) {
      conditions.push("p.year=@year");
      params.year = input.year;
    }
    if (input.tags.length) {
      const placeholders = input.tags.map((tag, index) => {
        params["tag" + index] = tag;
        return "@tag" + index;
      });
      const matched = `SELECT COUNT(*) FROM dbo.ProjectTags pt WHERE pt.projectId=p.id
        AND pt.tagId IN (${placeholders.join(",")})`;
      conditions.push(
        input.mode === "all" ? `(${matched})=@tagCount` : `(${matched})>0`,
      );
      params.tagCount = input.tags.length;
    }
    const terms = input.search.match(/"[^"]+"|[^\s"]+/gu) ?? [];
    terms.forEach((token, index) => {
      const term = token.replace(/^"|"$/g, "");
      params["text" + index] = "%" + escapeLike(term) + "%";
      params["canonical" + index] = canonicalTag(term).toLowerCase();
      const text = "@text" + index;
      const fields = [
        "p.name",
        "p.domain",
        "p.description",
        "p.technologies",
        "p.contact",
        "c.name",
        "CONVERT(varchar(4),p.year)",
      ];
      conditions.push(
        "(" +
          fields
            .map(
              (field) =>
                `${field} COLLATE Latin1_General_100_CI_AS LIKE ${text} ESCAPE '~'`,
            )
            .join(" OR ") +
          ` OR EXISTS (SELECT 1 FROM dbo.ProjectTags pt JOIN dbo.Tags t ON t.id=pt.tagId
        WHERE pt.projectId=p.id AND (t.name COLLATE Latin1_General_100_CI_AS LIKE ${text} ESCAPE '~' OR t.normalized=@canonical${index})))`,
      );
    });
    const from =
      "FROM dbo.Projects p JOIN dbo.Categories c ON c.id=p.categoryId WHERE " +
      conditions.join(" AND ");
    const result = await query(
      pool,
      `SELECT COUNT(*) AS total ${from};
      SELECT ${projection} ${from} ORDER BY p.updatedAt DESC,p.id DESC OFFSET @offset ROWS FETCH NEXT 25 ROWS ONLY;`,
      params,
    );
    const [count, rows] = result.recordsets as unknown as [
      { total: number }[],
      ProjectRow[],
    ];
    res.json({ items: rows.map(present), total: count[0].total, pageSize: 25 });
  });

  routes.get("/projects/:id", permit("Viewer"), async (req, res) => {
    const {
      recordset: [row],
    } = await query<ProjectRow>(
      pool,
      `SELECT ${projection}
      FROM dbo.Projects p JOIN dbo.Categories c ON c.id=p.categoryId WHERE p.id=@id`,
      { id: id.parse(req.params.id) },
    );
    if (!row || (row.archived && req.user!.role !== "Admin"))
      throw new HttpError(404, "הפרויקט לא נמצא");
    res.json(present(row));
  });

  routes.post("/projects", permit("Editor"), async (req, res) => {
    const input = projectInput.parse(req.body);
    const projectId = await transaction(pool, (tx) =>
      writeProject(tx, input, req.user!.id),
    );
    res.status(201).json({ id: projectId });
  });
  routes.put("/projects/:id", permit("Editor"), async (req, res) => {
    const input = projectInput.extend({ version }).parse(req.body);
    const { version: expected, ...fields } = input;
    await transaction(pool, (tx) =>
      writeProject(tx, fields, req.user!.id, {
        id: id.parse(req.params.id),
        version: expected,
      }),
    );
    res.sendStatus(204);
  });
  routes.patch("/projects/:id/archive", permit("Admin"), async (req, res) => {
    const { archived, version: expected } = z
      .object({ archived: z.boolean(), version })
      .parse(req.body);
    const projectId = id.parse(req.params.id);
    await transaction(pool, async (tx) => {
      const result = await query(
        tx,
        `UPDATE dbo.Projects SET archived=@archived,updatedAt=SYSUTCDATETIME()
        WHERE id=@projectId AND version=@expected AND archived<>@archived`,
        { archived, projectId, expected },
      );
      if (!result.rowsAffected[0])
        throw new HttpError(409, "הפרויקט השתנה. יש לפתוח אותו מחדש.");
      await audit(
        tx,
        req.user!.id,
        archived ? "project.archive" : "project.restore",
        projectId,
      );
    });
    res.sendStatus(204);
  });
  return routes;
}
