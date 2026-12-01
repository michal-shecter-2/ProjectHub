import { useEffect, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { api, message, type User } from "./api";

const roles = { Admin: "מנהל", Editor: "עורך", Viewer: "צופה" };

export function UserAdmin({
  current,
  onCurrentChanged,
}: {
  current: User;
  onCurrentChanged: () => void;
}) {
  const [users, setUsers] = useState<User[]>([]);
  const [selected, setSelected] = useState<User | "new" | null>(null);
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [changePassword, setChangePassword] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api<User[]>("/users", controller.signal)
      .then(setUsers)
      .catch((error) => {
        if (!controller.signal.aborted) setError(message(error));
      });
    return () => controller.abort();
  }, [revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (selected === "new") {
        await api("/users", undefined, "POST", {
          username: fields.get("username"),
          role: fields.get("role"),
          password: fields.get("password"),
        });
      } else if (selected) {
        await api("/users/" + selected.id, undefined, "PATCH", {
          role: fields.get("role"),
          active: fields.get("active") === "on",
          password: fields.get("password") ?? undefined,
        });
        if (selected.id === current.id) onCurrentChanged();
      }
      setSelected(null);
      setChangePassword(false);
      refresh((value) => value + 1);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="heading">
        <h1>ניהול משתמשים</h1>
        {!selected && (
          <button
            className="primary"
            onClick={() => {
              setError("");
              setSelected("new");
            }}
          >
            <Plus size={18} /> משתמש חדש
          </button>
        )}
      </header>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {selected ? (
        <form className="panel detail stack" onSubmit={save}>
          {selected === "new" ? (
            <label>
              שם משתמש
              <input name="username" maxLength={100} required dir="auto" />
            </label>
          ) : (
            <h2 dir="auto">{selected.username}</h2>
          )}
          <label>
            הרשאה
            <select
              name="role"
              defaultValue={selected === "new" ? "Viewer" : selected.role}
            >
              {Object.entries(roles).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {selected !== "new" && (
            <label className="check">
              <input
                type="checkbox"
                checked={changePassword}
                onChange={(event) => setChangePassword(event.target.checked)}
              />
              שינוי סיסמה
            </label>
          )}
          {(selected === "new" || changePassword) && (
            <label>
              {selected === "new" ? "סיסמה" : "סיסמה חדשה"}
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                required
              />
            </label>
          )}
          {selected !== "new" && (
            <label className="check">
              <input
                name="active"
                type="checkbox"
                defaultChecked={selected.active}
              />{" "}
              משתמש פעיל
            </label>
          )}
          <div className="actions">
            <button className="primary" disabled={busy}>
              שמירה
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError("");
                setSelected(null);
                setChangePassword(false);
              }}
            >
              ביטול
            </button>
          </div>
        </form>
      ) : (
        <div className="panel scroll">
          <table>
            <thead>
              <tr>
                <th>שם משתמש</th>
                <th>הרשאה</th>
                <th>סטטוס</th>
                <th>פעולה</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>
                    <bdi>{user.username}</bdi>
                  </td>
                  <td>{roles[user.role]}</td>
                  <td>{user.active ? "פעיל" : "חסום"}</td>
                  <td>
                    <button
                      className="text-button"
                      onClick={() => {
                        setError("");
                        setSelected(user);
                      }}
                    >
                      עריכה
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
