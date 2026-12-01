import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { Archive, Folder, Layers, LogOut, Users } from "lucide-react";
import { api, message, type User } from "./api";
import { Projects } from "./projects";
import { UserAdmin } from "./users";
import "./style.css";

function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = Object.fromEntries(new FormData(event.currentTarget));
      onLogin(await api<User>("/auth/login", undefined, "POST", data));
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <form className="panel stack" onSubmit={submit}>
        <Brand />
        <h1>כניסה למאגר הפרויקטים</h1>
        <label>
          שם משתמש
          <input
            name="username"
            autoComplete="username"
            required
            autoFocus
            dir="auto"
          />
        </label>
        <label>
          סיסמה
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "מתחבר…" : "התחברות"}
        </button>
      </form>
    </main>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="mark">
        <Layers size={20} />
      </span>
      <b dir="ltr">ProjectHub</b>
    </div>
  );
}

function App() {
  const [user, setUser] = useState<User | null>();
  const [view, setView] = useState<"projects" | "archive" | "users">(
    "projects",
  );
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<User | null>("/auth/me", controller.signal)
      .then(setUser)
      .catch((error) => {
        if (!controller.signal.aborted) setError(message(error));
      });
    return () => controller.abort();
  }, []);

  async function logout() {
    setError("");
    try {
      await api("/auth/logout", undefined, "POST");
      setView("projects");
      setUser(null);
    } catch (error) {
      setError(message(error));
    }
  }

  if (user === undefined)
    return (
      <main className="login">
        <p role="status">{error || "טוען את המערכת…"}</p>
      </main>
    );
  if (!user) return <Login onLogin={setUser} />;

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="ניווט ראשי">
          <button
            aria-current={view === "projects" ? "page" : undefined}
            onClick={() => setView("projects")}
          >
            <Folder size={18} /> פרויקטים
          </button>
          {user.role === "Admin" && (
            <>
              <button
                aria-current={view === "archive" ? "page" : undefined}
                onClick={() => setView("archive")}
              >
                <Archive size={18} /> ארכיון
              </button>
              <button
                aria-current={view === "users" ? "page" : undefined}
                onClick={() => setView("users")}
              >
                <Users size={18} /> משתמשים
              </button>
            </>
          )}
        </nav>
        <footer>
          <b dir="auto">{user.username}</b>
          <button onClick={logout}>
            <LogOut size={16} /> יציאה
          </button>
        </footer>
      </aside>
      <main className="content">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {view === "users" ? (
          <UserAdmin
            current={user}
            onCurrentChanged={() => {
              setUser(null);
              setView("projects");
            }}
          />
        ) : (
          <Projects key={view} archived={view === "archive"} role={user.role} />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
