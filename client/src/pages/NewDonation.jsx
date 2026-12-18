import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, LocateFixed, MapPin, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import api from "../services/api";
import useGeolocation from "../hooks/useGeolocation";
import { useToast } from "../components/Toast";
import { FOOD_CATEGORIES, apiError } from "../lib/format";

const initial = { title: "", description: "", category: "Prepared meals", quantity: "", unit: "meals", pickupAddress: "", pickupNotes: "", expiresAt: "" };
const toLocalInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function NewDonation() {
  const [form, setForm] = useState(initial);
  const [coords, setCoords] = useState(null);       // { lat, lng, source }
  const [manual, setManual] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();
  const { locate, locating } = useGeolocation();

  const change = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const minDate = toLocalInput(new Date(Date.now() + 60000));
  const maxDate = toLocalInput(new Date(Date.now() + 14 * 86400000));

  async function useGps() {
    try { const p = await locate(); setCoords({ lat: p.lat, lng: p.lng, source: "device" }); toast.success(`Pickup point captured (±${p.accuracyMeters} m)`); }
    catch (e) { toast.error(e.message); }
  }
  function setManualCoord(key, value) {
    const next = { ...(coords || { source: "manual" }), [key]: value, source: "manual" };
    setCoords(next);
  }

  async function submit(e) {
    e.preventDefault(); setError("");
    const payload = { ...form, quantity: Number(form.quantity), expiresAt: new Date(form.expiresAt).toISOString() };
    if (coords && coords.lat !== undefined && coords.lat !== "" && coords.lng !== undefined && coords.lng !== "") {
      payload.lat = Number(coords.lat); payload.lng = Number(coords.lng); payload.locationSource = coords.source;
    }
    setBusy(true);
    try { await api.post("/donations", payload); setDone(true); setTimeout(() => navigate("/dashboard"), 1400); }
    catch (err) { setError(apiError(err, "Could not publish donation")); }
    finally { setBusy(false); }
  }

  return (
    <div className="form-page">
      <Link to="/dashboard" className="back-link"><ArrowLeft size={16} /> Back to overview</Link>
      <div className="form-heading">
        <span className="eyebrow">GIVE GOOD FOOD A NEW HOME</span>
        <h1>Share a little <em>goodness.</em></h1>
        <p>Add the details so a nearby organisation can plan a safe, timely pickup. NGOs can claim part of your donation, so large batches can help several communities.</p>
      </div>

      {done ? (
        <div className="success-panel"><CheckCircle2 size={35} /><h2>Your donation is live!</h2><p>It's now visible on the rescue board.</p></div>
      ) : (
        <form className="donation-form" onSubmit={submit}>
          <div className="form-section-title"><span>01</span><div><b>What's on offer?</b><small>Tell the community about your surplus food.</small></div></div>
          <label>Donation title<input name="title" value={form.title} onChange={change} placeholder="e.g. Fresh lunch boxes" required maxLength="100" /></label>
          <label>Food category<select name="category" value={form.category} onChange={change}>{FOOD_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Description<textarea name="description" value={form.description} onChange={change} placeholder="What should the NGO know about this food?" rows="3" /></label>
          <div className="two-fields">
            <label>Quantity<input type="number" name="quantity" min="1" max="100000" step="1" value={form.quantity} onChange={change} placeholder="e.g. 40" required /></label>
            <label>Unit<select name="unit" value={form.unit} onChange={change}><option value="meals">Meals</option><option value="kg">Kilograms</option><option value="boxes">Boxes</option><option value="packs">Packs</option></select></label>
          </div>

          <div className="form-section-title spaced"><span>02</span><div><b>Pickup and timing</b><small>Help the NGO plan the rescue.</small></div></div>
          <label>Pickup address<input name="pickupAddress" value={form.pickupAddress} onChange={change} placeholder="Street, area, city" required /></label>

          <div className="gps-box">
            <div className="gps-head">
              <MapPin size={18} />
              <div><b>Pin the pickup point (recommended)</b><small>Lets NGOs see distance and rank nearby food first. Without it, your listing still works but shows “distance unavailable”.</small></div>
            </div>
            {coords?.lat !== undefined && coords?.lat !== "" && !manual ? (
              <div className="gps-result"><LocateFixed size={16} /> {Number(coords.lat).toFixed(5)}, {Number(coords.lng).toFixed(5)} <em>({coords.source === "device" ? "from device GPS" : "entered manually"})</em>
                <button type="button" className="link-button" onClick={() => setCoords(null)}><X size={13} /> Remove</button></div>
            ) : null}
            <div className="gps-actions">
              <button type="button" className="button button-ghost button-small" onClick={useGps} disabled={locating}><LocateFixed size={15} /> {locating ? "Locating…" : "Use my current location"}</button>
              <button type="button" className="link-button" onClick={() => setManual(!manual)}>{manual ? "Hide manual entry" : "Enter coordinates manually"}</button>
            </div>
            {manual && (
              <div className="two-fields">
                <label>Latitude<input type="number" step="any" min="-90" max="90" value={coords?.lat ?? ""} onChange={(e) => setManualCoord("lat", e.target.value)} placeholder="17.4126" /></label>
                <label>Longitude<input type="number" step="any" min="-180" max="180" value={coords?.lng ?? ""} onChange={(e) => setManualCoord("lng", e.target.value)} placeholder="78.4482" /></label>
              </div>
            )}
            <small className="field-hint">Use this while you are at the pickup location. Your browser will ask for permission.</small>
          </div>

          <label>Pickup notes<textarea name="pickupNotes" value={form.pickupNotes} onChange={change} placeholder="Entrance, contact person, collection instructions…" rows="2" /></label>
          <label>Best-before / expiry time<input type="datetime-local" name="expiresAt" min={minDate} max={maxDate} value={form.expiresAt} onChange={change} required />
            <small className="field-hint">After this time the donation is automatically removed from the board and can no longer be claimed or collected. It is a listing deadline, not a food-safety assessment — only share food that has been safely handled and stored.</small>
          </label>
          {error && <div className="form-error">{error}</div>}
          <div className="form-submit-row"><span>Review your details before publishing.</span><button className="button button-dark" disabled={busy}>{busy ? "Publishing…" : "Publish donation"} <ArrowRight size={17} /></button></div>
        </form>
      )}
    </div>
  );
}
