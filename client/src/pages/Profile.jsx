import { useState } from "react";
import { CheckCircle2, LocateFixed, MapPin } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/Toast";
import useGeolocation from "../hooks/useGeolocation";
import { FOOD_CATEGORIES, apiError, dateTime } from "../lib/format";

export default function Profile() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const { locate, locating } = useGeolocation();
  const ngo = user.role === "ngo";
  const [form, setForm] = useState({ name: user.name, organizationName: user.organizationName || "", phone: user.phone || "", address: user.address || "", foodPreferences: user.foodPreferences || [], serviceRadiusKm: user.serviceRadiusKm ?? 25 });
  const [pos, setPos] = useState(null);
  const [busy, setBusy] = useState(false);

  const change = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const togglePref = (c) => setForm({ ...form, foodPreferences: form.foodPreferences.includes(c) ? form.foodPreferences.filter((x) => x !== c) : [...form.foodPreferences, c] });

  async function capture() {
    try { const p = await locate(); setPos(p); toast.success(`Location captured (±${p.accuracyMeters} m). Save to keep it.`); }
    catch (e) { toast.error(e.message); }
  }
  async function save(e, extra = {}) {
    e?.preventDefault(); setBusy(true);
    try {
      const body = { ...form, ...extra };
      if (pos) { body.lat = pos.lat; body.lng = pos.lng; }
      const { data } = await api.patch("/auth/me", body);
      setUser(data.user); setPos(null); toast.success("Profile saved");
    } catch (err) { toast.error(apiError(err)); } finally { setBusy(false); }
  }

  const saved = user.location;
  return (
    <div className="form-page">
      <div className="form-heading"><span className="eyebrow">YOUR ACCOUNT</span><h1>Profile & <em>location.</em></h1>
        <p>{ngo ? "Your saved base location is the default starting point for distance matching." : "Keep your contact details up to date for NGOs collecting from you."}</p></div>
      <form className="donation-form" onSubmit={save}>
        <label>Full name<input name="name" value={form.name} onChange={change} required maxLength="80" /></label>
        {ngo && <label>Organisation name<input name="organizationName" value={form.organizationName} onChange={change} required /></label>}
        <div className="two-fields">
          <label>Phone<input name="phone" value={form.phone} onChange={change} /></label>
          <label>Area / address<input name="address" value={form.address} onChange={change} placeholder="Area, city" /></label>
        </div>

        {ngo && (
          <>
            <div className="field-group"><b>Food you can use</b><small>Matching food gets a higher score. Leave empty to accept anything.</small>
              <div className="chip-row">{FOOD_CATEGORIES.map((c) => <button type="button" key={c} className={`chip ${form.foodPreferences.includes(c) ? "chip-on" : ""}`} onClick={() => togglePref(c)}>{c}</button>)}</div></div>
            <label>Usual service radius (km)<input type="number" min="1" max="500" name="serviceRadiusKm" value={form.serviceRadiusKm} onChange={change} /></label>
          </>
        )}

        <div className="gps-box">
          <div className="gps-head"><MapPin size={18} /><div><b>Saved location</b>
            <small>{saved ? `Saved ${saved.lat.toFixed(5)}, ${saved.lng.toFixed(5)}${user.locationUpdatedAt ? ` · ${dateTime(user.locationUpdatedAt)}` : ""}` : "None saved yet."}</small></div></div>
          {pos && <div className="gps-result"><CheckCircle2 size={16} /> New: {pos.lat.toFixed(5)}, {pos.lng.toFixed(5)} <em>(not saved yet)</em></div>}
          <div className="gps-actions">
            <button type="button" className="button button-ghost button-small" onClick={capture} disabled={locating}><LocateFixed size={15} /> {locating ? "Locating…" : "Use my current location"}</button>
            {saved && <button type="button" className="link-button" onClick={() => save(null, { clearLocation: true })}>Remove saved location</button>}
          </div>
        </div>
        <div className="form-submit-row"><span>Changes apply immediately.</span><button className="button button-dark" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button></div>
      </form>
    </div>
  );
}
