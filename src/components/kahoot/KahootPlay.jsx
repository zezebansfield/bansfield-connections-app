import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { KahootShell, Leaderboard, PlayerChips, QuestionStage } from "./shared";
import { api, currentUser, useKahootSession } from "./api";

function KahootPlay() {
  const { code: rawCode } = useParams();
  const code = (rawCode || "").toUpperCase();
  const { userId, username } = currentUser();
  const [joined, setJoined] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [pendingIndex, setPendingIndex] = useState(null);
  const [answerError, setAnswerError] = useState("");
  const { session, error } = useKahootSession(joined ? code : null, {
    userId,
  });

  useEffect(() => {
    let cancelled = false;
    setJoined(false);
    setJoinError("");
    api(`/kahoot/sessions/${code}/join`, {
      method: "POST",
      body: JSON.stringify({ user_id: userId }),
    })
      .then(() => {
        if (!cancelled) setJoined(true);
      })
      .catch((err) => {
        if (!cancelled) setJoinError(err.message || "Could not join the game");
      });
    return () => {
      cancelled = true;
    };
  }, [code, userId]);

  useEffect(() => {
    setPendingIndex(null);
  }, [session?.phase, session?.questionNumber]);

  const chooseAnswer = async (answerIndex) => {
    if (pendingIndex != null || session?.you?.answered) return;
    setPendingIndex(answerIndex);
    setAnswerError("");
    try {
      await api(`/kahoot/sessions/${code}/answer`, {
        method: "POST",
        body: JSON.stringify({ user_id: userId, answer_index: answerIndex }),
      });
    } catch (err) {
      setPendingIndex(null);
      setAnswerError(err.message || "Could not lock in that answer");
    }
  };

  const scoreAside =
    session && session.you ? (
      <span className="kahoot-score-pill">
        {session.you.score} pts
        {session.you.streak > 1 ? ` · streak ${session.you.streak}` : ""}
      </span>
    ) : null;

  return (
    <KahootShell title={session ? session.title : "Play"} aside={scoreAside}>
      {joinError && (
        <div className="kahoot-panel">
          <div className="kahoot-error">{joinError}</div>
          <Link to="/kahoot" className="kahoot-primary">
            Back to Kahoot
          </Link>
        </div>
      )}
      {!joinError && !session && (
        <p className="kahoot-status">Joining as {username}…</p>
      )}
      {error && session && <div className="kahoot-error">{error}</div>}
      {session && !session.you && (
        <div className="kahoot-panel">
          <p>You are not in this game anymore.</p>
          <Link to="/kahoot" className="kahoot-primary">
            Back to Kahoot
          </Link>
        </div>
      )}
      {session && session.you && session.phase === "lobby" && (
        <section className="kahoot-lobby">
          <p className="kahoot-kicker">You&apos;re in</p>
          <h1>Playing as {session.you.username}</h1>
          <p className="kahoot-hint">
            Game code {session.code}. Waiting for {session.hostName} to start.
          </p>
          <PlayerChips players={session.players} />
        </section>
      )}
      {session && session.you && (session.phase === "question" || session.phase === "reveal") && (
        <>
          <QuestionStage
            session={session}
            interactive
            pendingIndex={pendingIndex}
            onSelect={chooseAnswer}
          />
          {session.phase === "question" && (session.you.answered || pendingIndex != null) && (
            <p className="kahoot-locked">Answer locked in</p>
          )}
          {answerError && <div className="kahoot-error">{answerError}</div>}
          {session.phase === "reveal" && (
            <Leaderboard players={session.players} youId={session.you.id} />
          )}
        </>
      )}
      {session && session.you && session.phase === "leaderboard" && (
        <section className="kahoot-final">
          <h1>Leaderboard</h1>
          <Leaderboard players={session.players} youId={session.you.id} featured />
          <Link to="/kahoot" className="kahoot-primary">
            Back to Kahoot
          </Link>
        </section>
      )}
    </KahootShell>
  );
}

export default KahootPlay;
