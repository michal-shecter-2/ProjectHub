import { useEffect, useState, type FormEvent } from "react";
import { Archive, ArrowRight, Plus, Search, X } from "lucide-react";
import {
  api,
  message,
  type Catalog,
  type Project,
  type ProjectPage,
  type Role,
} from "./api";

const emptyCatalog: Catalog = { categories: [], tags: [] };
const emptyPage: ProjectPage = { items: [], total: 0, pageSize: 25 };

export function Projects({
  archived,
  role,
}: {
  archived: boolean;
  role: Role;
}) {
  const [catalog, setCatalog] = useState(emptyCatalog);
  const [data, setData] = useState(emptyPage);
  const [search, setSearch] = useState("");
  const [categoryId, setCategory] = useState("");
  const [year, setYear] = useState("");
  const [tags, setTags] = useState<number[]>([]);
  const [mode, setMode] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Project | "new" | null>(null);
  const [editing, setEditing] = useState(false);
  const [revision, refresh] = useState(0);
  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setCatalogError("");
    api<Catalog>("/catalog", controller.signal)
      .then(setCatalog)
      .catch((error) => {
        if (!controller.signal.aborted) setCatalogError(message(error));
      });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const timeout = setTimeout(async () => {
      const params = new URLSearchParams({
        mode,
        archived: String(archived),
        page: String(page),
      });
      if (search.trim()) params.set("search", search);
      if (categoryId) params.set("categoryId", categoryId);
      if (/^\d{1,4}$/.test(year) && Number(year) > 0) params.set("year", year);
      if (tags.length) params.set("tags", tags.join(","));
      try {
        setData(
          await api<ProjectPage>("/projects?" + params, controller.signal),
        );
      } catch (error) {
        if (!controller.signal.aborted) setError(message(error));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [search, categoryId, year, tags, mode, page, archived, revision]);

  function addTag(id: number) {
    setTags((current) => (current.includes(id) ? current : [...current, id]));
    setPage(1);
  }
  function back() {
    setSelected(null);
    setEditing(false);
    setError("");
  }
  function saved() {
    back();
    setPage(1);
    refresh((value) => value + 1);
  }
  async function archive(project: Project) {
    const action = archived
      ? "לשחזר את הפרויקט?"
      : "להעביר את הפרויקט לארכיון?";
    if (!window.confirm(action)) return;
    setBusy(true);
    setError("");
    try {
      await api("/projects/" + project.id + "/archive", undefined, "PATCH", {
        archived: !archived,
        version: project.version,
      });
      saved();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  if (selected)
    return (
      <>
        <button className="back" onClick={back}>
          <ArrowRight size={16} /> חזרה לרשימה
        </button>
        {selected === "new" || editing ? (
          <ProjectForm
            project={selected === "new" ? undefined : selected}
            catalog={catalog}
            onSaved={saved}
            onCancel={back}
          />
        ) : (
          <section className="panel detail stack">
            <header className="heading">
              <h1 dir="auto">{selected.name}</h1>
              <div className="actions">
                {!archived && role !== "Viewer" && (
                  <button className="primary" onClick={() => setEditing(true)}>
                    עריכה
                  </button>
                )}
                {role === "Admin" && (
                  <button disabled={busy} onClick={() => archive(selected)}>
                    <Archive size={16} /> {archived ? "שחזור" : "העברה לארכיון"}
                  </button>
                )}
              </div>
            </header>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <dl className="meta">
              <div>
                <dt>קטגוריה</dt>
                <dd dir="auto">{selected.category}</dd>
              </div>
              <div>
                <dt>תחום</dt>
                <dd dir="auto">{selected.domain || "—"}</dd>
              </div>
              <div>
                <dt>שנה</dt>
                <dd>{selected.year ?? "—"}</dd>
              </div>
              <div>
                <dt>איש קשר</dt>
                <dd dir="auto">{selected.contact || "—"}</dd>
              </div>
              <div>
                <dt>עדכון אחרון</dt>
                <dd>
                  {new Date(selected.updatedAt).toLocaleDateString("he-IL")}
                </dd>
              </div>
            </dl>
            {selected.description && (
              <section>
                <h2>תיאור</h2>
                <p className="pre" dir="auto">
                  {selected.description}
                </p>
              </section>
            )}
            {selected.technologies && (
              <section>
                <h2>טכנולוגיות</h2>
                <p className="pre" dir="auto">
                  {selected.technologies}
                </p>
              </section>
            )}
            <div className="chips">
              {selected.tags.map((tag) => (
                <button
                  className="chip"
                  key={tag.id}
                  onClick={() => {
                    addTag(tag.id);
                    back();
                  }}
                >
                  <bdi>{tag.name}</bdi>
                </button>
              ))}
            </div>
          </section>
        )}
      </>
    );

  return (
    <>
      <header className="heading">
        <h1>{archived ? "ארכיון פרויקטים" : "כל הפרויקטים"}</h1>
        {!archived && role !== "Viewer" && (
          <button className="primary" onClick={() => setSelected("new")}>
            <Plus size={18} /> פרויקט חדש
          </button>
        )}
      </header>
      <section className="panel filters" aria-label="חיפוש וסינון">
        <label className="search">
          <Search size={18} />
          <input
            aria-label="חיפוש פרויקטים"
            placeholder="חיפוש לפי שם, תיאור או טכנולוגיה"
            dir="auto"
            value={search}
            maxLength={250}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <div className="filter-row">
          <select
            aria-label="קטגוריה"
            value={categoryId}
            onChange={(event) => {
              setCategory(event.target.value);
              setPage(1);
            }}
          >
            <option value="">כל הקטגוריות</option>
            {catalog.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          <input
            className="year"
            aria-label="שנה"
            placeholder="שנה"
            inputMode="numeric"
            maxLength={4}
            value={year}
            onChange={(event) => {
              setYear(event.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="הוספת תגית לסינון"
            value=""
            onChange={(event) => addTag(Number(event.target.value))}
          >
            <option value="" disabled>
              בחירת תגית
            </option>
            {catalog.tags
              .filter((tag) => !tags.includes(tag.id))
              .map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
          </select>
          {tags.length > 1 && (
            <select
              aria-label="התאמת תגיות"
              value={mode}
              onChange={(event) => {
                setMode(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">כל התגיות (AND)</option>
              <option value="any">לפחות תגית אחת (OR)</option>
            </select>
          )}
          {(search || categoryId || year || tags.length > 0) && (
            <button
              onClick={() => {
                setSearch("");
                setCategory("");
                setYear("");
                setTags([]);
                setMode("all");
                setPage(1);
              }}
            >
              ניקוי סינון
            </button>
          )}
        </div>
        {!!tags.length && (
          <div className="chips">
            {tags.map((id) => (
              <button
                className="chip"
                key={id}
                onClick={() => {
                  setTags(tags.filter((tag) => tag !== id));
                  setPage(1);
                }}
              >
                <bdi>
                  {catalog.tags.find((tag) => tag.id === id)?.name ?? id}
                </bdi>
                <X size={13} />
              </button>
            ))}
          </div>
        )}
      </section>
      {(error || catalogError) && (
        <p className="error" role="alert">
          {error || catalogError}{" "}
          <button onClick={() => refresh((value) => value + 1)}>נסה שוב</button>
        </p>
      )}
      <section className="panel table-panel" aria-busy={loading}>
        <header className="table-header" role="status">
          {loading ? "טוען פרויקטים…" : `${data.total} פרויקטים`}
        </header>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>פרויקט</th>
                <th>קטגוריה</th>
                <th>תחום</th>
                <th>תגיות</th>
                <th>איש קשר</th>
                <th>שנה</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((project) => (
                <tr key={project.id}>
                  <td>
                    <button
                      className="text-button"
                      onClick={() => setSelected(project)}
                    >
                      <bdi>{project.name}</bdi>
                    </button>
                  </td>
                  <td>
                    <bdi>{project.category}</bdi>
                  </td>
                  <td>
                    <bdi>{project.domain || "—"}</bdi>
                  </td>
                  <td>
                    <div className="chips">
                      {project.tags.slice(0, 3).map((tag) => (
                        <button
                          className="chip"
                          key={tag.id}
                          onClick={() => addTag(tag.id)}
                        >
                          <bdi>{tag.name}</bdi>
                        </button>
                      ))}
                      {project.tags.length > 3 && (
                        <span dir="ltr">+{project.tags.length - 3}</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <bdi>{project.contact || "—"}</bdi>
                  </td>
                  <td>{project.year ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && !error && !data.items.length && (
          <p className="empty">לא נמצאו פרויקטים.</p>
        )}
        {(data.total > data.pageSize || page > 1) && (
          <footer className="pagination">
            <button
              disabled={page === 1 || loading}
              onClick={() => setPage(page - 1)}
            >
              הקודם
            </button>
            <span>עמוד {page}</span>
            <button
              disabled={page * data.pageSize >= data.total || loading}
              onClick={() => setPage(page + 1)}
            >
              הבא
            </button>
          </footer>
        )}
      </section>
    </>
  );
}

function ProjectForm({
  project,
  catalog,
  onSaved,
  onCancel,
}: {
  project?: Project;
  catalog: Catalog;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [tags, setTags] = useState(project?.tags.map((tag) => tag.name) ?? []);
  const [pendingTag, setPendingTag] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function addTag() {
    const tag = pendingTag.trim();
    if (tag && !tags.includes(tag)) setTags([...tags, tag]);
    setPendingTag("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      await api(
        project ? "/projects/" + project.id : "/projects",
        undefined,
        project ? "PUT" : "POST",
        {
          ...fields,
          tags: pendingTag.trim() ? [...tags, pendingTag.trim()] : tags,
          year: fields.year ? Number(fields.year) : null,
          version: project?.version,
        },
      );
      onSaved();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel detail stack" onSubmit={submit}>
      <h1>{project ? "עריכת פרויקט" : "פרויקט חדש"}</h1>
      <div className="form-grid">
        <label>
          שם פרויקט
          <input
            required
            name="name"
            defaultValue={project?.name}
            maxLength={250}
            dir="auto"
          />
        </label>
        <label>
          קטגוריה
          <select
            required
            name="categoryId"
            defaultValue={project?.categoryId ?? ""}
          >
            <option value="" disabled>
              בחירת קטגוריה
            </option>
            {catalog.categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          תחום
          <input
            name="domain"
            defaultValue={project?.domain ?? ""}
            maxLength={250}
            dir="auto"
          />
        </label>
        <label>
          שנה
          <input
            type="number"
            name="year"
            min="1"
            max="9999"
            defaultValue={project?.year ?? ""}
          />
        </label>
        <label>
          איש קשר
          <input
            name="contact"
            defaultValue={project?.contact ?? ""}
            maxLength={250}
            dir="auto"
          />
        </label>
      </div>
      <label>
        תיאור
        <textarea
          name="description"
          rows={5}
          defaultValue={project?.description ?? ""}
          dir="auto"
        />
      </label>
      <label>
        טכנולוגיות
        <textarea
          name="technologies"
          rows={2}
          defaultValue={project?.technologies ?? ""}
          dir="auto"
        />
      </label>
      <div className="stack">
        <label>
          תגיות
          <input
            list="tag-options"
            dir="auto"
            value={pendingTag}
            maxLength={100}
            onChange={(event) => setPendingTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTag();
              }
            }}
          />
        </label>
        <datalist id="tag-options">
          {catalog.tags.map((tag) => (
            <option key={tag.id} value={tag.name} />
          ))}
        </datalist>
        <div className="chips">
          <button type="button" onClick={addTag} disabled={!pendingTag.trim()}>
            <Plus size={16} /> הוספת תגית
          </button>
          {tags.map((tag) => (
            <button
              type="button"
              key={tag}
              className="chip"
              onClick={() => setTags(tags.filter((name) => name !== tag))}
            >
              <bdi>{tag}</bdi>
              <X size={13} />
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="primary" disabled={busy}>
          {busy ? "שומר…" : "שמירה"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          ביטול
        </button>
      </div>
    </form>
  );
}
