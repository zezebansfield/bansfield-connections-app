import { useCallback, useEffect, useState } from "react";
import { API_BASE_URL } from "../../config";

export const SCORING_BLURB =
  "Correct answers score 600 points, plus up to 200 for answering quickly. Each extra correct answer in a row adds 50, up to another 200. A question maxes out at 1000.";

export const ANSWER_META = [
  { color: "#e21b3c", shape: "triangle" },
  { color: "#1368ce", shape: "diamond" },
  { color: "#d89e00", shape: "circle" },
  { color: "#26890c", shape: "square" },
];

export function playJoinUrl(code) {
  const path = window.location.pathname;
  const marker = "/kahoot";
  const index = path.indexOf(marker);
  const base = index >= 0 ? path.slice(0, index) : "";
  return `${window.location.origin}${base}/kahoot/play/${code}`;
}

export function currentUser() {
  const userId = Number(localStorage.getItem("userId"));
  const username = localStorage.getItem("username") || "";
  return { userId, username };
}

export async function api(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    cache: "no-store",
    ...options,
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "true",
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export function useKahootSession(code, { userId, hostUserId } = {}) {
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!code) return null;
    const params = new URLSearchParams();
    params.set("t", String(Date.now()));
    if (userId) params.set("user_id", String(userId));
    if (hostUserId) params.set("host_user_id", String(hostUserId));
    try {
      const data = await api(`/kahoot/sessions/${code}?${params.toString()}`);
      setSession(data);
      setError("");
      return data;
    } catch (err) {
      if (err.status === 404) setSession(null);
      setError(err.message || "Could not reach the game");
      return null;
    }
  }, [code, userId, hostUserId]);

  useEffect(() => {
    if (!code) return undefined;
    load();
    const id = window.setInterval(load, 1000);
    return () => window.clearInterval(id);
  }, [code, load]);

  return { session, error, reload: load };
}
