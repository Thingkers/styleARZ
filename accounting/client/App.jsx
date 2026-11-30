import { useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { api } from "../../client/src/api";
import IncomeExpense from "../../client/src/pages/admin/IncomeExpense";
import "../../client/src/styles.css";

const TOKEN_KEY = "sa-token";
const STAFF_ROLES = ["admin", "superadmin"];

function Login({ onSignedIn }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/auth/login", { method: "POST", body: { email, password } });
      localStorage.setItem(TOKEN_KEY, data.token);
      onSignedIn(data.user);
    } catch (err) {
      setError(err.message || "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page wrap" style={{ maxWidth: 420, margin: "4rem auto" }}>
      <p className="kicker">StyleARZ</p>
      <h1>Accounting</h1>
      <p className="muted">Sign in with your StyleARZ admin account.</p>
      <form className="fin-modal-form" onSubmit={submit} style={{ padding: 0 }}>
        <label>
          Email
          <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" className="btn solid" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) {
      setChecking(false);
      return;
    }
    api("/api/auth/me")
      .then((data) => setUser(data.user || null))
      .catch(() => localStorage.removeItem(TOKEN_KEY))
      .finally(() => setChecking(false));
  }, []);

  function signOut() {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }

  if (checking) return <p className="muted" style={{ padding: "2rem" }}>Loading…</p>;
  if (!user || !STAFF_ROLES.includes(user.role)) return <Login onSignedIn={setUser} />;

  return (
    <BrowserRouter>
      <header className="admin-dash-head" style={{ padding: "0.9rem 1.2rem", margin: 0 }}>
        <div>
          <p className="kicker">StyleARZ</p>
          <strong>Accounting</strong>
        </div>
        <div className="admin-dash-head-right">
          <a className="admin-dash-acct-link" href="https://stylearz.com/admin">
            Back to StyleARZ admin
          </a>
          <span className="muted">{user.name || user.email}</span>
          <button type="button" className="btn line small" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>
      <main className="page wrap admin-dashboard">
        <Routes>
          <Route path="*" element={<IncomeExpense />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}
