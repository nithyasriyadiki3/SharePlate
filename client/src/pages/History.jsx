import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, FilterX, MapPin, Truck } from "lucide-react";
import api from "../services/api";
import { EmptyState, Spinner, StatusBadge, Timeline, UnitTotals } from "../components/Bits";
import { apiError, dateOnly, dateTime, distanceText, qty, STATUS_LABEL } from "../lib/format";

const STATUSES = ["claimed", "picked_up", "delivered", "cancelled", "expired"];

export default function History() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ status: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 10 };
      Object.entries(filters).forEach(([k, v]) => v && (params[k] = v));
      const res = await api.get("/history", { params });
      setData(res.data); setError("");
    } catch (e) { setError(apiError(e, "Could not load your rescue history")); }
    finally { setLoading(false); }
  }, [filters, page]);
  useEffect(() => { load(); }, [load]);

  const set = (k, v) => { setFilters({ ...filters, [k]: v }); setPage(1); };
  const impact = data?.impact;
  const pg = data?.pagination;
  const filtered = filters.status || filters.from || filters.to;

  return (
    <div className="dashboard-page">
      <div className="welcome-row">
        <div>
          <span className="eyebrow">YOUR RESCUE RECORD</span>
          <h1>Rescue <em>history.</em></h1>
          <p>Every claim you've made — with timings, outcomes and what actually reached people.</p>
        </div>
      </div>

      {impact && (
        <div className="stats-grid">
          <div className="stat-card"><span>Total claims</span><strong>{impact.claims.total}</strong></div>
          <div className="stat-card"><span>Delivered claims</span><strong>{impact.claims.delivered}</strong></div>
          <div className="stat-card wide"><span>Verified delivered</span><strong className="small"><UnitTotals byUnit={impact.byUnit} field="delivered" empty="—" /></strong></div>
          <div className="stat-card wide"><span>Not delivered</span><strong className="small"><UnitTotals byUnit={impact.byUnit} field="notDelivered" empty="—" /></strong></div>
        </div>
      )}

      <div className="filter-bar">
        <label>Outcome
          <select value={filters.status} onChange={(e) => set("status", e.target.value)}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <label>Claimed from<input type="date" value={filters.from} onChange={(e) => set("from", e.target.value)} /></label>
        <label>Claimed to<input type="date" value={filters.to} onChange={(e) => set("to", e.target.value)} /></label>
        {filtered && <button className="button button-ghost button-small" onClick={() => { setFilters({ status: "", from: "", to: "" }); setPage(1); }}><FilterX size={14} /> Clear</button>}
      </div>

      {error && <div className="form-error">{error}</div>}
      {loading && !data ? <Spinner /> : data?.history.length === 0 ? (
        <EmptyState title={filtered ? "No matching claims" : "No rescues yet"} message={filtered ? "Try different filters." : "Once you claim food, every step is recorded here."} link={filtered ? undefined : "/discover"} buttonText="Find food to rescue" />
      ) : (
        <div className="history-list">
          {data?.history.map((h) => (
            <article className="history-item" key={h.claimId}>
              <button className="history-head" onClick={() => setOpen({ ...open, [h.claimId]: !open[h.claimId] })} aria-expanded={!!open[h.claimId]}>
                <div className="history-title">
                  <strong>{h.title}</strong>
                  <span>{h.donor?.organizationName || h.donor?.name} · {h.category}</span>
                </div>
                <div className="history-qty">
                  <b>{qty(h.status === "delivered" ? h.deliveredQuantity : h.quantity, h.unit)}</b>
                  <small>{h.status === "delivered" && h.shortfallQuantity > 0 ? `of ${h.quantity} claimed` : h.status === "delivered" ? "delivered" : "claimed"}</small>
                </div>
                <StatusBadge status={h.status} />
                <span className="date-text">{dateOnly(h.claimedAt)}</span>
                {open[h.claimId] ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
              {open[h.claimId] && (
                <div className="history-body">
                  <div className="history-facts">
                    <span><MapPin size={14} /> {h.pickupAddress}</span>
                    {h.distanceKm != null && <span><Truck size={14} /> {distanceText(h.distanceKm)} (straight line, at claim time)</span>}
                    <span>Claimed <b>{dateTime(h.claimedAt)}</b></span>
                    {h.pickedUpAt && <span>Picked up <b>{dateTime(h.pickedUpAt)}</b></span>}
                    {h.deliveredAt && <span>Delivered <b>{dateTime(h.deliveredAt)}</b></span>}
                    {h.cancelledAt && <span>Cancelled <b>{dateTime(h.cancelledAt)}</b></span>}
                    {h.expiredAt && <span>Expired <b>{dateTime(h.expiredAt)}</b></span>}
                    {h.shortfallQuantity > 0 && <span className="warn">Not delivered: <b>{qty(h.shortfallQuantity, h.unit)}</b></span>}
                    {h.deliveryNote && <span>Note: “{h.deliveryNote}”</span>}
                  </div>
                  <Timeline events={h.events} />
                </div>
              )}
            </article>
          ))}
          {pg && pg.pages > 1 && (
            <div className="pager">
              <button className="button button-ghost button-small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {pg.page} of {pg.pages} · {pg.total} claims</span>
              <button className="button button-ghost button-small" disabled={page >= pg.pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
