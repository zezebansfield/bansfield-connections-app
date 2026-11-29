import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import KahootHome from "./kahoot/KahootHome";
import KahootCreate from "./kahoot/KahootCreate";
import KahootHost from "./kahoot/KahootHost";
import KahootPlay from "./kahoot/KahootPlay";
import "./kahoot/Kahoot.css";

function RequireUser({ children }) {
  const location = useLocation();
  const userId = localStorage.getItem("userId");
  const username = localStorage.getItem("username");

  if (!userId || !username) {
    const returnTo = `${location.pathname}${location.search}`;
    return (
      <Navigate to={`/?returnTo=${encodeURIComponent(returnTo)}`} replace />
    );
  }

  return children;
}

function Kahoot() {
  useEffect(() => {
    const previous = document.title;
    document.title = "Kahoot";
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <RequireUser>
      <Routes>
        <Route index element={<KahootHome />} />
        <Route path="create" element={<KahootCreate />} />
        <Route path="host/:code" element={<KahootHost />} />
        <Route path="play/:code" element={<KahootPlay />} />
      </Routes>
    </RequireUser>
  );
}

export default Kahoot;
