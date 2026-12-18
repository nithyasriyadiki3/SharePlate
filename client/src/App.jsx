import { Navigate, Route, Routes } from "react-router-dom";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import Discover from "./pages/Discover";
import NewDonation from "./pages/NewDonation";
import History from "./pages/History";
import Profile from "./pages/Profile";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import { useAuth } from "./context/AuthContext";

function HomeRedirect(){const {user,loading}=useAuth();if(loading)return <div className="loading-screen">Loading SharePlate…</div>;return user?<Navigate to="/dashboard" replace/>:<Landing/>;}
export default function App(){return <Routes><Route path="/" element={<HomeRedirect/>}/><Route path="/login" element={<Auth mode="login"/>}/><Route path="/register" element={<Auth mode="register"/>}/><Route element={<ProtectedRoute/>}><Route element={<Layout/>}><Route path="/dashboard" element={<Dashboard/>}/><Route path="/discover" element={<Discover/>}/><Route path="/profile" element={<Profile/>}/><Route element={<ProtectedRoute role="ngo"/>}><Route path="/history" element={<History/>}/></Route><Route element={<ProtectedRoute role="donor"/>}><Route path="/donations/new" element={<NewDonation/>}/></Route></Route></Route><Route path="*" element={<Navigate to="/" replace/>}/></Routes>;}
