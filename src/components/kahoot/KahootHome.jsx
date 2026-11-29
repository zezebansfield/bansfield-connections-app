import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KahootShell } from "./shared";
import { SCORING_BLURB, api, currentUser } from "./api";

function KahootHome() {
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [hostingId, setHostingId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api("/kahoots")
      .then((data) => {
        if (!cancelled) setQuizzes(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load quizzes");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const joinGame = async (event) => {
    event.preventDefault();
    const gameCode = code.trim().toUpperCase();
    if (gameCode.length < 4) {
      setError("Enter the game code");
      return;
    }
    setJoining(true);
    setError("");
    try {
      await api(`/kahoot/sessions/${gameCode}`);
      navigate(`/kahoot/play/${gameCode}`);
    } catch (err) {
      setError(err.message || "Could not find that game");
      setJoining(false);
    }
  };

  const hostQuiz = async (quizId) => {
    setHostingId(quizId);
    setError("");
    try {
      const session = await api("/kahoot/sessions", {
        method: "POST",
        body: JSON.stringify({
          quiz_id: quizId,
          host_user_id: currentUser().userId,
        }),
      });
      navigate(`/kahoot/host/${session.code}`);
    } catch (err) {
      setError(err.message || "Could not host that quiz");
      setHostingId(null);
    }
  };

  return (
    <KahootShell title="Live quiz">
      <div className="kahoot-panel">
        <h1>Host or join a Kahoot</h1>
        <p>{SCORING_BLURB} Each question lasts 30 seconds.</p>
        <div className="kahoot-home-actions">
          <Link to="/kahoot/create" className="kahoot-primary">
            Create a quiz
          </Link>
          <Link to="/home" className="kahoot-secondary">
            Back to Connections
          </Link>
        </div>
      </div>

      <div className="kahoot-panel">
        <h2>Join with a code</h2>
        <form className="kahoot-join-form" onSubmit={joinGame}>
          <input
            type="text"
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder="Game code"
            value={code}
            onChange={(event) =>
              setCode(
                event.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, "")
                  .slice(0, 6)
              )
            }
          />
          <button type="submit" className="kahoot-primary" disabled={joining}>
            {joining ? "Joining…" : "Join"}
          </button>
        </form>
        <p className="kahoot-hint">
          You can also open the host&apos;s link or scan their QR code. You play
          as {currentUser().username}.
        </p>
      </div>

      {error && <div className="kahoot-error">{error}</div>}

      <div className="kahoot-panel">
        <h2>Quizzes</h2>
        {loading ? (
          <p>Loading quizzes…</p>
        ) : quizzes.length === 0 ? (
          <p>No quizzes yet. Create the first one.</p>
        ) : (
          <ul className="kahoot-quiz-list">
            {quizzes.map((quiz) => (
              <li key={quiz.id}>
                <div>
                  <strong>{quiz.title}</strong>
                  <span>
                    {quiz.question_count}{" "}
                    {quiz.question_count === 1 ? "question" : "questions"} · by{" "}
                    {quiz.creator_name} ·{" "}
                    {new Date(quiz.created_at).toLocaleDateString()}
                  </span>
                </div>
                <button
                  type="button"
                  className="kahoot-primary"
                  disabled={hostingId === quiz.id}
                >
                <Link to={`/kahoot/create?id=${quiz.id}`}>
                  {hostingId === quiz.id ? "Editing..." : "Edit"}
                </Link>
                </button>
                <button
                  type="button"
                  className="kahoot-primary"
                  disabled={hostingId === quiz.id}
                  onClick={() => hostQuiz(quiz.id)}
                >
                  {hostingId === quiz.id ? "Starting…" : "Host"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </KahootShell>
  );
}

export default KahootHome;
