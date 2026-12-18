import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { HeartHandshake, History, LayoutDashboard, LogOut, PlusCircle, Search, UserCog, Utensils } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isDonor = user?.role === "donor";
  function signOut() { logout(); navigate("/"); }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" to="/"><span className="brand-mark"><Utensils size={19}/></span>shareplate<span className="brand-dot">.</span></Link>
        <div className="side-label">WORKSPACE</div>
        <NavLink to="/dashboard" className={({isActive}) => `side-link ${isActive ? "active" : ""}`}><LayoutDashboard size={18}/> Overview</NavLink>
        <NavLink to="/discover" className={({isActive}) => `side-link ${isActive ? "active" : ""}`}><Search size={18}/> {isDonor ? "Explore network" : "Find food"}</NavLink>
        {isDonor && <NavLink to="/donations/new" className={({isActive}) => `side-link ${isActive ? "active" : ""}`}><PlusCircle size={18}/> Add donation</NavLink>}
        {!isDonor && <NavLink to="/history" className={({isActive}) => `side-link ${isActive ? "active" : ""}`}><History size={18}/> Rescue history</NavLink>}
        <NavLink to="/profile" className={({isActive}) => `side-link ${isActive ? "active" : ""}`}><UserCog size={18}/> Profile & location</NavLink>
        <div className="sidebar-bottom">
          <div className="help-card"><HeartHandshake size={21}/><strong>Small acts. Big impact.</strong><p>Every rescued meal is a step toward a kinder food system.</p></div>
          <div className="profile-row"><div className="avatar">{user?.name?.[0]?.toUpperCase() || "S"}</div><div className="profile-meta"><strong>{user?.name}</strong><span>{user?.role === "ngo" ? "NGO partner" : "Food donor"}</span></div><button className="icon-button" onClick={signOut} title="Sign out"><LogOut size={17}/></button></div>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar"><div><span className="eyebrow">YOUR SHAREPLATE</span><strong>{user?.organizationName || user?.name}</strong></div><div className="topbar-right"><span className="live-dot"/> Community rescue network</div></header>
        <div className="page-content"><Outlet/></div>
      </main>
    </div>
  );
}
