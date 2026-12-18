import { useEffect, useState } from "react";
import { Clock3, Package } from "lucide-react";
import { STATUS_LABEL, timeLeft, qty } from "../lib/format";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

export function StatusBadge({ status }) {
  return <span className={`status status-${status}`}>{STATUS_LABEL[status] || status}</span>;
}

/** Live countdown that re-renders every 30s. */
export function TimeLeft({ expiresAt }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const { text, tone } = timeLeft(expiresAt, now);
  return <span className={`time-left time-${tone}`}><Clock3 size={14} />{text}</span>;
}

/** Per-unit totals, e.g. "40 meals · 12 kg". Units are never summed together. */
export function UnitTotals({ byUnit, field, empty = "0" }) {
  const entries = Object.entries(byUnit || {}).filter(([, v]) => v[field] > 0);
  if (!entries.length) return <>{empty}</>;
  return <>{entries.map(([u, v], i) => <span key={u} className="unit-total">{i > 0 && <i> · </i>}{qty(v[field], u)}</span>)}</>;
}

export function OtpDigits({ code, locked }) {
  return (
    <div className={`otp-digits ${locked ? "otp-locked" : ""}`} aria-label={`Pickup code ${code}`}>
      {String(code || "------").split("").map((d, i) => <span key={i}>{d}</span>)}
    </div>
  );
}

export function EmptyState({ icon, title = "Nothing here yet", message, link, buttonText }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon || <Package />}</div>
      <h3>{title}</h3>
      <p>{message}</p>
      {link && <Link className="button button-dark" to={link}>{buttonText} <ArrowRight size={16} /></Link>}
    </div>
  );
}

export function Timeline({ events }) {
  if (!events?.length) return null;
  return (
    <ol className="timeline">
      {events.map((e, i) => (
        <li key={i} className={`tl-${e.type}`}>
          <span className="tl-dot" />
          <div><b>{e.type.replace(/_/g, " ")}</b><small>{new Date(e.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small>{e.note && <p>{e.note}</p>}</div>
        </li>
      ))}
    </ol>
  );
}

export function Spinner({ label = "Loading…" }) {
  return <div className="spinner-wrap"><span className="spinner" />{label}</div>;
}
