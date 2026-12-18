import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Utensils } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Auth({ mode }) {
  const isRegister = mode === "register";
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name:"", email:"", password:"", role:"donor", organizationName:"", phone:"", address:"" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function change(e) { setForm({...form, [e.target.name]:e.target.value}); }
  async function submit(e) {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      if (isRegister) await register(form);
      else await login({ email:form.email, password:form.password });
      navigate("/dashboard");
    } catch (err) { setError(err.response?.data?.message || "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }
  return <div className="auth-page"><div className="auth-left"><Link className="brand brand-light" to="/"><span className="brand-mark"><Utensils size={18}/></span>shareplate<span className="brand-dot">.</span></Link><div className="auth-promise"><span className="eyebrow light">GOOD FOOD SHOULD GO FURTHER</span><h1>Be part of a<br/><em>better food story.</em></h1><p>One community. Less waste. More meals shared.</p></div><div className="auth-foot">Every meal deserves a destination.</div></div><div className="auth-right"><Link to="/" className="back-link"><ArrowLeft size={16}/> Back to home</Link><div className="auth-form-wrap"><span className="eyebrow">{isRegister ? "START YOUR JOURNEY" : "WELCOME BACK"}</span><h2>{isRegister ? "Create your account." : "Good to see you."}</h2><p className="form-intro">{isRegister ? "Tell us a little about yourself to get started." : "Log in to continue making a difference."}</p><form onSubmit={submit}>
      {isRegister && <><label>Full name<input name="name" value={form.name} onChange={change} placeholder="Your name" required maxLength="80"/></label><label>I am joining as<select name="role" value={form.role} onChange={change}><option value="donor">Food donor</option><option value="ngo">NGO / community organisation</option></select></label>{form.role==="ngo" && <label>Organisation name<input name="organizationName" value={form.organizationName} onChange={change} placeholder="Your organisation" required/></label>}<label>Phone number<input name="phone" value={form.phone} onChange={change} placeholder="Contact number"/></label><label>Area / pickup location<input name="address" value={form.address} onChange={change} placeholder="Area, city"/></label></>}
      <label>Email address<input type="email" name="email" value={form.email} onChange={change} placeholder="you@example.com" required/></label><label>Password<input type="password" name="password" value={form.password} onChange={change} placeholder={isRegister?"At least 6 characters":"Your password"} required minLength="6"/></label>
      {error && <div className="form-error">{error}</div>}<button className="button button-dark auth-submit" disabled={busy}>{busy ? "Please wait…" : isRegister ? "Create account" : "Log in"} <ArrowRight size={17}/></button>
    </form><p className="auth-switch">{isRegister ? "Already part of SharePlate?" : "New to SharePlate?"} <Link to={isRegister?"/login":"/register"}>{isRegister?"Log in":"Create an account"}</Link></p></div></div></div>;
}
