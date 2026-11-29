import { z } from "zod";

export const id = z.coerce.number().int().min(1).max(2147483647);
export const role = z.enum(["Admin", "Editor", "Viewer"]);
export const year = z.number().int().min(1).max(9999);
const tagText = z.string().trim().min(1).max(100);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

export const projectInput = z.object({
  name: z.string().trim().min(1).max(250),
  categoryId: id,
  domain: optional(250),
  description: optional(50000),
  technologies: optional(50000),
  contact: optional(250),
  year: year.nullish().transform((value) => value ?? null),
  tags: z.array(tagText).max(100).default([]),
});
export const version = z
  .string()
  .regex(/^[a-f0-9]{16}$/i)
  .transform((value) => Buffer.from(value, "hex"));
export type ProjectInput = z.output<typeof projectInput>;
export type Role = z.infer<typeof role>;

const aliases = new Map(
  Object.entries({
    csharp: "C#",
    "c sharp": "C#",
    nodejs: "Node.js",
    posgresql: "PostgreSQL",
    "net 6": ".NET 6",
    בטחוני: "ביטחוני",
    ביטחון: "ביטחוני",
    azurestorage: "Azure Storage",
    wpf: "WPF",
    react: "React",
    angular: "Angular",
    ".net": ".NET",
    sql: "SQL",
  }),
);

export function canonicalTag(input: string) {
  const cleaned = input.normalize("NFC").trim().replace(/\s+/gu, " ");
  return aliases.get(cleaned.toLowerCase()) ?? cleaned;
}

export function escapeLike(input: string) {
  return input.replace(/[~%_\[]/g, "~$&");
}
