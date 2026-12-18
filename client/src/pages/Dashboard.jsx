import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Clock3, Heart, KeyRound, MapPin, MapPinned, PackageCheck, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Truck, XCircle } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/Toast";
import Modal from "../components/Modal";
import useGeolocation from "../hooks/useGeolocation";
import { EmptyState, OtpDigits, Spinner, StatusBadge, TimeLeft, Timeline, UnitTotals } from "../components/Bits";
import { apiError, dateTime, distanceText, qty } from "../lib/format";

export default function Dashboard() {
  const { user } = useAuth();
  const donor = user.role === "donor";
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api.get("/dashboard/summary"), api.get("/donations/mine")]);
      setSummary(s.data.summary);
      setItems(d.data.donations);
      setError("");
    } catch (e) {
      setError(apiError(e, "Could not load your dashboard"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000); // pick up expiry, pickups and deliveries without a manual refresh
    return () => clearInterval(t);
  }, [load]);

  if (loading) return <Spinner label="Loading your dashboard…" />;
  const c = summary?.claims || {};

  const stats = donor
    ? [
        { icon: <PackageCheck />, label: "Donations listed", value: summary?.donations?.total ?? 0 },
        { icon: <Sparkles />, label: "Open on the board", value: summary?.donations?.open ?? 0 },
        { icon: <Clock3 />, label: "Claims in progress", value: c.active ?? 0 },
        { icon: <Heart />, label: "Claims delivered", value: c.delivered ?? 0 }
      ]
    : [
        { icon: <KeyRound />, label: "Awaiting pickup", value: c.awaitingPickup ?? 0 },
        { icon: <Truck />, label: "In transit", value: c.inTransit ?? 0 },
        { icon: <Heart />, label: "Delivered", value: c.delivered ?? 0 },
        { icon: <XCircle />, label: "Cancelled / expired", value: (c.cancelled ?? 0) + (c.expired ?? 0) }
      ];

  const ngoClaims = items
    .flatMap((d) => (d.claims || []).map((cl) => ({ ...cl, donation: d })))
    .sort((a, b) => new Date(b.claimedAt) - new Date(a.claimedAt));
  const activeClaims = ngoClaims.filter((x) => ["claimed", "picked_up"].includes(x.status));
  const recentClaims = ngoClaims.filter((x) => !["claimed", "picked_up"].includes(x.status)).slice(0, 4);

  return (
    <div className="dashboard-page">
      <div className="welcome-row">
        <div>
          <span className="eyebrow">{donor ? "DONOR DASHBOARD" : "NGO DASHBOARD"}</span>
          <h1>Hello, {user.name.split(" ")[0]}. <em>Let's do good.</em></h1>
          <p>{donor ? "Manage your donations, verify pickups and see your impact." : "Track your active rescues, pickup codes and deliveries."}</p>
        </div>
        <div className="welcome-actions">
          <button className="button button-ghost" onClick={load} title="Refresh"><RefreshCw size={16} /></button>
          <Link className="button button-dark" to={donor ? "/donations/new" : "/discover"}>
            {donor ? <Plus size={17} /> : <Search size={17} />} {donor ? "Add a donation" : "Find food"}
          </Link>
        </div>
      </div>

      {error && <div className="form-error">{error}</div>}

      <div className="stats-grid">
        {stats.map((s) => (
          <div className="stat-card" key={s.label}>
            <div className="stat-icon">{s.icon}</div>
            <span>{s.label}</span>
            <strong>{s.value}</strong>
          </div>
        ))}
      </div>

      <ImpactBanner summary={summary} donor={donor} />

      {donor ? <DonorSection items={items} reload={load} /> : (
        <>
          <div className="section-row">
            <div><span className="eyebrow">YOUR ACTIVE RESCUES</span><h2>In progress</h2></div>
            <Link className="subtle-link" to="/discover">Find more food <ArrowRight size={15} /></Link>
          </div>
          {activeClaims.length === 0 ? (
            <EmptyState message="No active rescues. Claim some food and your pickup code will appear here." link="/discover" buttonText="Find food to rescue" />
          ) : (
            <div className="claim-grid">{activeClaims.map((cl) => <NgoClaimCard key={cl._id} claim={cl} reload={load} />)}</div>
          )}
          {recentClaims.length > 0 && (
            <>
              <div className="section-row">
                <div><span className="eyebrow">RECENTLY FINISHED</span><h2>Latest outcomes</h2></div>
                <Link className="subtle-link" to="/history">Full rescue history <ArrowRight size={15} /></Link>
              </div>
              <div className="table-card">
                {recentClaims.map((cl) => (
                  <div className="donation-row" key={cl._id}>
                    <div className="food-thumb"><PackageCheck /></div>
                    <div className="donation-info"><strong>{cl.donation.title}</strong><span>{qty(cl.status === "delivered" ? cl.deliveredQuantity ?? cl.quantity : cl.quantity, cl.donation.unit)} · {cl.donation.donor?.organizationName || cl.donation.donor?.name}</span></div>
                    <StatusBadge status={cl.status} />
                    <span className="date-text">{dateTime(cl.deliveredAt || cl.cancelledAt || cl.expiredAt || cl.claimedAt)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function ImpactBanner({ summary, donor }) {
  const by = summary?.byUnit || {};
  const hasDelivered = Object.values(by).some((u) => u.delivered > 0);
  return (
    <div className="impact-banner">
      <div className="impact-symbol"><Sparkles /></div>
      <div className="impact-main">
        <span className="eyebrow light">VERIFIED IMPACT · NGO-CONFIRMED DELIVERIES</span>
        <h2>{hasDelivered ? <UnitTotals byUnit={by} field="delivered" /> : "Nothing delivered yet"}</h2>
        <p>
          {hasDelivered ? <>≈ <b>{summary.estimatedMealsRescued.toLocaleString()}</b> meals equivalent (estimate). </> : ""}
          Only quantities confirmed at delivery are counted — units are never mixed.
          {donor && Object.values(by).some((u) => u.notDelivered > 0) && <> Not delivered / lapsed: <b><UnitTotals byUnit={by} field="notDelivered" /></b>.</>}
        </p>
      </div>
      <div className="impact-decoration">✳</div>
    </div>
  );
}

/* ------------------------------ donor ------------------------------ */

function DonorSection({ items, reload }) {
  if (items.length === 0) {
    return <EmptyState message="You haven't created any donations yet." link="/donations/new" buttonText="Create your first donation" />;
  }
  return (
    <>
      <div className="section-row">
        <div><span className="eyebrow">YOUR DONATION HISTORY</span><h2>Your donations</h2></div>
        <Link className="subtle-link" to="/donations/new">Create donation <ArrowRight size={15} /></Link>
      </div>
      <div className="donation-stack">{items.map((d) => <DonorDonation key={d._id} donation={d} reload={reload} />)}</div>
    </>
  );
}

function DonorDonation({ donation: d, reload }) {
  const claimed = d.quantity - d.remainingQuantity - d.expiredQuantity;
  const pct = Math.round(((d.quantity - d.remainingQuantity - d.expiredQuantity) / d.quantity) * 100);
  return (
    <article className="donation-card">
      <header>
        <div>
          <h3>{d.title}</h3>
          <span className="muted">{d.category} · listed {dateTime(d.createdAt)}</span>
        </div>
        <div className="header-right">{!d.isExpired && <TimeLeft expiresAt={d.expiresAt} />}<StatusBadge status={d.status} /></div>
      </header>
      <div className="qty-bar" title={`${claimed} claimed of ${d.quantity}`}><span style={{ width: `${Math.min(100, pct)}%` }} /></div>
      <div className="qty-legend">
        <span><b>{qty(d.quantity, d.unit)}</b> listed</span>
        <span><b>{qty(d.availableQuantity, d.unit)}</b> still available</span>
        <span><b>{qty(Math.max(0, claimed), d.unit)}</b> claimed</span>
        {d.expiredQuantity > 0 && <span className="warn"><b>{qty(d.expiredQuantity, d.unit)}</b> expired unclaimed</span>}
      </div>
      {d.claims?.length > 0 && (
        <div className="claim-history">
          <strong>Claims</strong>
          {d.claims.map((cl) => <DonorClaimRow key={cl._id} donation={d} claim={cl} reload={reload} />)}
        </div>
      )}
    </article>
  );
}

function DonorClaimRow({ donation, claim, reload }) {
  const toast = useToast();
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  async function verify(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`/donations/${donation._id}/claims/${claim._id}/verify-pickup`, { otp });
      toast.success(data.message);
      setOtp("");
      reload();
    } catch (err) {
      toast.error(apiError(err, "Could not verify the code"));
      setOtp("");
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="claim-row">
      <div className="claim-row-main">
        <div className="food-thumb"><Heart /></div>
        <div className="donation-info">
          <strong>{claim.ngo?.organizationName || claim.ngo?.name || "NGO"}</strong>
          <span>
            {qty(claim.quantity, donation.unit)} · claimed {dateTime(claim.claimedAt)}
            {claim.distanceKm != null && <> · {distanceText(claim.distanceKm)} away</>}
            {claim.ngo?.phone && <> · {claim.ngo.phone}</>}
          </span>
          {claim.status === "delivered" && <span>Delivered {qty(claim.deliveredQuantity ?? claim.quantity, donation.unit)} on {dateTime(claim.deliveredAt)}{claim.deliveryNote ? ` — “${claim.deliveryNote}”` : ""}</span>}
          {claim.lastKnownLocation && ["claimed", "picked_up"].includes(claim.status) && (
            <span className="loc-note"><MapPinned size={13} /> NGO shared a location {dateTime(claim.lastKnownLocation.at)} ({claim.lastKnownLocation.lat.toFixed(4)}, {claim.lastKnownLocation.lng.toFixed(4)})</span>
          )}
        </div>
        <StatusBadge status={claim.status} />
        <button className="link-button" onClick={() => setOpen(!open)}>{open ? "Hide" : "Timeline"}</button>
      </div>
      {claim.status === "claimed" && (
        <form className="otp-form" onSubmit={verify}>
          <ShieldCheck size={18} />
          <label>
            <span>Verify pickup</span>
            <small>Ask the NGO for their 6-digit code and enter it at handover.</small>
          </label>
          <input inputMode="numeric" pattern="\d{6}" maxLength={6} placeholder="000000" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} aria-label="Pickup code" />
          <button className="button button-dark button-small" disabled={busy || otp.length !== 6}>{busy ? "Checking…" : "Confirm handover"}</button>
        </form>
      )}
      {open && <Timeline events={claim.events} />}
    </div>
  );
}

/* ------------------------------- NGO ------------------------------- */

function NgoClaimCard({ claim, reload }) {
  const toast = useToast();
  const { locate, locating } = useGeolocation();
  const d = claim.donation;
  const [busy, setBusy] = useState("");
  const [deliver, setDeliver] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const url = `/donations/${d._id}/claims/${claim._id}`;

  async function run(key, fn, okMessage) {
    setBusy(key);
    try { const r = await fn(); toast.success(okMessage || r.data.message); await reload(); return true; }
    catch (err) { toast.error(apiError(err)); await reload(); return false; }
    finally { setBusy(""); }
  }

  async function shareLocation() {
    try {
      const pos = await locate();
      await run("loc", () => api.post(`${url}/location`, pos), "Location shared with the donor");
    } catch (err) { toast.error(err.message || apiError(err)); }
  }

  return (
    <article className="rescue-card">
      <header>
        <div><h3>{d.title}</h3><span className="muted">{d.donor?.organizationName || d.donor?.name}</span></div>
        <StatusBadge status={claim.status} />
      </header>
      <div className="rescue-meta">
        <span><PackageCheck size={15} /> {qty(claim.quantity, d.unit)}</span>
        <span><MapPin size={15} /> {d.pickupAddress}</span>
        {claim.distanceKm != null && <span><Truck size={15} /> {distanceText(claim.distanceKm)} · straight line</span>}
        <TimeLeft expiresAt={d.expiresAt} />
      </div>

      {claim.status === "claimed" && (
        <div className="otp-panel">
          <div>
            <span className="eyebrow">YOUR PICKUP CODE</span>
            <OtpDigits code={claim.pickupOtp} locked={claim.otpLocked} />
            <small>{claim.otpLocked ? "Too many wrong attempts — generate a new code." : "Tell this code to the donor at handover. Never share it before you arrive."}</small>
          </div>
          <button className="button button-ghost button-small" disabled={busy === "otp"} onClick={() => run("otp", () => api.post(`${url}/regenerate-otp`))}>
            <RefreshCw size={14} /> New code
          </button>
        </div>
      )}
      {claim.status === "picked_up" && (
        <div className="note-panel ok"><ShieldCheck size={18} /> Pickup verified {dateTime(claim.pickedUpAt)}. Confirm delivery once the food reaches people.</div>
      )}

      <footer>
        <button className="button button-ghost button-small" disabled={locating || busy === "loc"} onClick={shareLocation}><MapPinned size={14} /> {locating ? "Locating…" : "Share my location"}</button>
        {claim.status === "claimed" && <button className="button button-danger button-small" onClick={() => setConfirmCancel(true)}>Cancel claim</button>}
        {claim.status === "picked_up" && <button className="button button-dark button-small" onClick={() => setDeliver(true)}><Heart size={14} /> Mark delivered</button>}
      </footer>

      {deliver && <DeliverModal claim={claim} unit={d.unit} onClose={() => setDeliver(false)} onSubmit={(body) => run("deliver", () => api.post(`${url}/deliver`, body)).then((ok) => ok && setDeliver(false))} busy={busy === "deliver"} />}
      {confirmCancel && (
        <Modal title="Cancel this claim?" subtitle={`${qty(claim.quantity, d.unit)} will go straight back to the board for other NGOs.`} onClose={() => setConfirmCancel(false)}>
          <div className="modal-actions">
            <button className="button button-ghost" onClick={() => setConfirmCancel(false)}>Keep claim</button>
            <button className="button button-danger" disabled={busy === "cancel"} onClick={() => run("cancel", () => api.post(`${url}/cancel`, {})).then(() => setConfirmCancel(false))}>Yes, cancel</button>
          </div>
        </Modal>
      )}
    </article>
  );
}

function DeliverModal({ claim, unit, onClose, onSubmit, busy }) {
  const [amount, setAmount] = useState(String(claim.quantity));
  const [note, setNote] = useState("");
  const n = Number(amount);
  const valid = Number.isInteger(n) && n >= 1 && n <= claim.quantity;
  return (
    <Modal title="Confirm delivery" subtitle="Report how much actually reached people so impact stays accurate." onClose={onClose}>
      <label className="field">How much was delivered? (max {claim.quantity} {unit})
        <input type="number" min="1" max={claim.quantity} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {valid && n < claim.quantity && <p className="hint-warn">{claim.quantity - n} {unit} will be recorded as not delivered.</p>}
      <label className="field">Note (optional)
        <textarea rows="2" maxLength="300" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Where was it distributed? Anything spoiled?" />
      </label>
      <div className="modal-actions">
        <button className="button button-ghost" onClick={onClose}>Back</button>
        <button className="button button-dark" disabled={!valid || busy} onClick={() => onSubmit({ deliveredQuantity: n, note })}>{busy ? "Saving…" : "Confirm delivery"}</button>
      </div>
    </Modal>
  );
}
