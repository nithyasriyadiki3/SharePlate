import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Compass, Info, LocateFixed, MapPin, Minus, Navigation, Package, Plus, Sparkles } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/Toast";
import Modal from "../components/Modal";
import useGeolocation from "../hooks/useGeolocation";
import { EmptyState, OtpDigits, Spinner, TimeLeft } from "../components/Bits";
import { FOOD_CATEGORIES, apiError, distanceText, qty } from "../lib/format";

const RADII = [["", "Any distance"], ["2", "Within 2 km"], ["5", "Within 5 km"], ["10", "Within 10 km"], ["25", "Within 25 km"], ["50", "Within 50 km"]];

export default function Discover() {
  const { user } = useAuth();
  const ngo = user.role === "ngo";
  const toast = useToast();
  const { locate, locating } = useGeolocation();

  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("");
  const [radius, setRadius] = useState("");
  const [sort, setSort] = useState(ngo ? "match" : "expiry");
  const [deviceLoc, setDeviceLoc] = useState(null);
  const [claiming, setClaiming] = useState(null);
  const [claimed, setClaimed] = useState(null);

  const load = useCallback(async () => {
    try {
      const params = { sort };
      if (category) params.category = category;
      if (radius) params.radiusKm = radius;
      if (deviceLoc) { params.lat = deviceLoc.lat; params.lng = deviceLoc.lng; }
      const { data } = await api.get("/donations", { params });
      setItems(data.donations);
      setMeta(data.meta);
      setError("");
    } catch (e) {
      setError(apiError(e, "Could not load donations"));
      if (e.response?.status === 400 && radius) setRadius("");
    } finally {
      setLoading(false);
    }
  }, [category, radius, sort, deviceLoc]);

  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);

  async function useMyLocation() {
    try {
      const pos = await locate();
      setDeviceLoc(pos);
      toast.success("Using your current location for distances");
    } catch (e) { toast.error(e.message); }
  }

  const originLabel = meta?.origin
    ? meta.originSource === "request" ? "your current location" : "your saved profile location"
    : null;

  return (
    <div className="dashboard-page">
      <div className="welcome-row">
        <div>
          <span className="eyebrow">THE RESCUE BOARD</span>
          <h1>{ngo ? "Find your next" : "Explore the"} <em>good match.</em></h1>
          <p>{ngo ? "Open donations ranked by food fit, expiry urgency and how close they are." : "See what your community is sharing right now."}</p>
        </div>
        <div className="board-count">{items.length}<span>available</span></div>
      </div>

      <div className="filter-bar">
        <label>Category
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {FOOD_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Distance
          <select value={radius} onChange={(e) => setRadius(e.target.value)}>{RADII.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>
        <label>Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {ngo && <option value="match">Best match</option>}
            <option value="distance">Nearest</option>
            <option value="expiry">Expiring soonest</option>
          </select>
        </label>
        <button className={`button ${deviceLoc ? "button-dark" : "button-ghost"} button-small`} onClick={useMyLocation} disabled={locating}>
          <LocateFixed size={15} /> {locating ? "Locating…" : deviceLoc ? "Location on" : "Use my location"}
        </button>
      </div>

      <div className="match-note">
        <Info size={18} />
        <p>
          {originLabel ? <>Distances are measured from <b>{originLabel}</b> in a <b>straight line</b> (not road distance). </> : <>No location set — <Link to="/profile">save a base location</Link> or tap “Use my location” for distance matching. </>}
          {meta?.excludedWithoutLocation > 0 && <>{meta.excludedWithoutLocation} listing(s) without GPS are hidden by the distance filter. </>}
          The match score is a prioritisation aid, not a food-safety certification.
        </p>
      </div>

      {error && <div className="form-error">{error}</div>}

      {loading ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={<Package />} title="No open donations" message={radius || category ? "Nothing matches these filters. Try widening them." : "Check back soon — new rescue opportunities appear here."} />
      ) : (
        <div className="food-grid">
          {items.map((item) => <FoodCard key={item._id} item={item} ngo={ngo} onClaim={() => setClaiming(item)} />)}
        </div>
      )}

      {claiming && (
        <ClaimModal item={claiming} deviceLoc={deviceLoc} onClose={() => setClaiming(null)}
          onDone={(result) => { setClaiming(null); setClaimed(result); load(); }} />
      )}
      {claimed && (
        <Modal title="Claim confirmed 🎉" subtitle="Show this code to the donor when you collect the food." onClose={() => setClaimed(null)}>
          <OtpDigits code={claimed.otp} />
          <p className="modal-sub">{claimed.message} You can find this code any time on your dashboard.</p>
          <div className="modal-actions">
            <Link className="button button-dark" to="/dashboard" onClick={() => setClaimed(null)}>Go to my rescues</Link>
          </div>
        </Modal>
      )}
    </div>
  );
}

function FoodCard({ item, ngo, onClaim }) {
  const [showWhy, setShowWhy] = useState(false);
  const b = item.matchBreakdown;
  return (
    <article className="food-card">
      <div className="food-card-top">
        <span className="category-chip">{item.category}</span>
        {ngo && <button className="match-score" onClick={() => setShowWhy(!showWhy)} title="Why this score?"><Sparkles size={13} />{item.matchScore}% match</button>}
      </div>
      <h3>{item.title}</h3>
      <p>{item.description || "Good food looking for a good home."}</p>

      {showWhy && b && (
        <ul className="why-list">
          <li><span>Base</span><b>+{b.base}</b></li>
          <li><span>Food preference</span><b>+{b.preference}</b></li>
          <li><span>Expiry urgency</span><b>+{b.urgency}</b></li>
          <li><span>Proximity</span><b>+{b.proximity}</b></li>
          {b.addressText > 0 && <li><span>Address text match</span><b>+{b.addressText}</b></li>}
        </ul>
      )}

      <div className="food-meta">
        <span><Package size={15} />{qty(item.availableQuantity, item.unit)} left{item.availableQuantity < item.quantity && <em> of {item.quantity}</em>}</span>
        <TimeLeft expiresAt={item.expiresAt} />
        {item.distanceKm != null
          ? <span className="dist"><Navigation size={15} />{distanceText(item.distanceKm)} away{item.estimatedTravelMinutes ? ` · ~${item.estimatedTravelMinutes} min` : ""}</span>
          : <span className="dist muted"><Compass size={15} />Distance unavailable</span>}
      </div>
      <div className="food-location"><MapPin size={15} />{item.pickupAddress}</div>
      <div className="food-card-bottom">
        <span>Shared by <b>{item.donor?.organizationName || item.donor?.name || "Community donor"}</b></span>
        {ngo ? <button className="button button-dark button-small" onClick={onClaim}>Claim food <ArrowUpRight size={15} /></button> : <span className="donor-view-label">Community listing</span>}
      </div>
    </article>
  );
}

function ClaimModal({ item, deviceLoc, onClose, onDone }) {
  const max = item.availableQuantity;
  const [amount, setAmount] = useState(max);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const n = Number(amount);
  const valid = Number.isInteger(n) && n >= 1 && n <= max;
  const clamp = (v) => setAmount(Math.min(max, Math.max(1, Number(v) || 1)));

  async function submit() {
    setBusy(true); setError("");
    try {
      const body = { quantity: n };
      if (deviceLoc) { body.lat = deviceLoc.lat; body.lng = deviceLoc.lng; }
      const { data } = await api.post(`/donations/${item._id}/claim`, body);
      const claim = data.donation.claims.find((c) => c._id === data.claimId);
      onDone({ otp: claim?.pickupOtp, message: data.message });
    } catch (e) {
      setError(apiError(e, "Could not claim this donation"));
      if (e.response?.data?.available !== undefined) setAmount(Math.max(1, Math.min(n, e.response.data.available)));
    } finally { setBusy(false); }
  }

  return (
    <Modal title={`Claim “${item.title}”`} subtitle={`${qty(max, item.unit)} available — claim only what you can collect and distribute.`} onClose={onClose}>
      <div className="stepper">
        <button onClick={() => clamp(n - 1)} disabled={n <= 1} aria-label="Less"><Minus size={16} /></button>
        <input type="number" min="1" max={max} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Quantity" />
        <button onClick={() => clamp(n + 1)} disabled={n >= max} aria-label="More"><Plus size={16} /></button>
        <button className="link-button" onClick={() => setAmount(max)}>Take all</button>
      </div>
      <p className="modal-sub">
        {valid && n < max ? `${qty(max - n, item.unit)} will stay available for other NGOs.` : valid ? "You're taking everything that's left." : `Enter a whole number from 1 to ${max}.`}
        {item.distanceKm != null && <> Pickup is {distanceText(item.distanceKm)} away.</>}
      </p>
      {error && <div className="form-error">{error}</div>}
      <div className="modal-actions">
        <button className="button button-ghost" onClick={onClose}>Cancel</button>
        <button className="button button-dark" disabled={!valid || busy} onClick={submit}>{busy ? "Claiming…" : "Confirm claim"}</button>
      </div>
    </Modal>
  );
}
