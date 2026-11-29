export type Role = "Admin" | "Editor" | "Viewer";
export type User = {
  id: number;
  username: string;
  role: Role;
  active: boolean;
};
export type Option = { id: number; name: string };
export type Catalog = { categories: Option[]; tags: Option[] };
export type Project = {
  id: number;
  name: string;
  categoryId: number;
  category: string;
  domain: string | null;
  description: string | null;
  technologies: string | null;
  contact: string | null;
  year: number | null;
  tags: Option[];
  archived: boolean;
  updatedAt: string;
  version: string;
};
export type ProjectPage = { items: Project[]; total: number; pageSize: number };

export async function api<T>(
  path: string,
  signal?: AbortSignal,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api" + path, {
    signal,
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.message || "לא ניתן להשלים את הבקשה");
  }
  return response.status === 204 ||
    (response.status === 201 && !response.headers.get("content-type"))
    ? (undefined as T)
    : response.json();
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : "אירעה תקלה";
}
