import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ANSWER_META } from "./api";

export function KahootShell({ title, aside, children }) {
  const username = localStorage.getItem("username");
  return (
    <div className="kahoot-app">
      <header className="kahoot-topbar">
        <Link to="/kahoot" className="kahoot-brand">
          Kahoot
        </Link>
        {title ? <div className="kahoot-top-title">{title}</div> : <span />}
        <div className="kahoot-top-aside">
          {aside}
          {username && <span className="kahoot-user">{username}</span>}
        </div>
      </header>
      <main className="kahoot-main">{children}</main>
    </div>
  );
}

export function useCountdown(session) {
  const [now, setNow] = useState(Date.now());
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (!session?.serverNow) return;
    setOffset(session.serverNow - Date.now());
  }, [session?.serverNow]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);

  if (!session || session.phase !== "question" || !session.startedAt) {
    return { secondsLeft: 0, fraction: 0 };
  }

  const remaining = Math.max(
    0,
    session.startedAt + session.durationMs - (now + offset)
  );
  return {
    secondsLeft: Math.ceil(remaining / 1000),
    fraction: remaining / session.durationMs,
  };
}

function Shape({ type }) {
  if (type === "triangle") {
    return (
      <svg viewBox="0 0 32 32" className="kahoot-shape" aria-hidden="true">
        <path d="M16 4 L28 26 H4 Z" fill="white" />
      </svg>
    );
  }
  if (type === "diamond") {
    return (
      <svg viewBox="0 0 32 32" className="kahoot-shape" aria-hidden="true">
        <path d="M16 3 L29 16 L16 29 L3 16 Z" fill="white" />
      </svg>
    );
  }
  if (type === "circle") {
    return (
      <svg viewBox="0 0 32 32" className="kahoot-shape" aria-hidden="true">
        <circle cx="16" cy="16" r="11" fill="white" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" className="kahoot-shape" aria-hidden="true">
      <rect x="6" y="6" width="20" height="20" fill="white" />
    </svg>
  );
}

function QuestionBanner({ src }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    setHidden(false);
  }, [src]);

  if (!src || hidden) return null;
  return (
    <img
      className="kahoot-banner"
      src={src}
      alt="Question banner"
      onError={() => setHidden(true)}
    />
  );
}

export function QuestionStage({ session, interactive, onSelect, pendingIndex }) {
  const { secondsLeft, fraction } = useCountdown(session);
  const question = session.question;
  const revealed = session.phase === "reveal";
  const you = session.you;
  const selectedIndex =
    pendingIndex != null ? pendingIndex : you ? you.answerIndex : null;
  const locked = !interactive || revealed || secondsLeft <= 0 || !!you?.answered;

  if (!question) return null;

  return (
    <section className="kahoot-stage">
      <div className="kahoot-stage-meta">
        Question {session.questionNumber} of {session.questionCount}
        {session.phase === "question" && (
          <span>
            {session.answeredCount} / {session.playerCount} answered
          </span>
        )}
      </div>
      <QuestionBanner src={question.bannerImage} />
      <div className="kahoot-prompt-row">
        {session.phase === "question" && (
          <div
            className={`kahoot-clock ${secondsLeft <= 5 ? "is-low" : ""}`}
            aria-live="polite"
          >
            {secondsLeft}
          </div>
        )}
        <h2>{question.prompt}</h2>
      </div>
      {session.phase === "question" && (
        <div className="kahoot-timer" aria-hidden="true">
          <div
            className={`kahoot-timer-bar ${secondsLeft <= 5 ? "is-low" : ""}`}
            style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%` }}
          />
        </div>
      )}
      {revealed && you && (
        <div className={`kahoot-result ${you.correct ? "is-correct" : "is-wrong"}`}>
          {you.timedOut && <strong>Time&apos;s up</strong>}
          {!you.timedOut && you.correct && <strong>+{you.lastPoints}</strong>}
          {!you.timedOut && !you.correct && <strong>Not quite</strong>}
          {you.correct && (
            <p>
              600 base
              {you.lastSpeedBonus > 0 ? ` + ${you.lastSpeedBonus} speed` : ""}
              {you.lastStreakBonus > 0 ? ` + ${you.lastStreakBonus} streak` : ""}
            </p>
          )}
          {!you.correct && <p>Answer streak reset</p>}
          {you.correct && you.streak > 1 && <p>Answer streak: {you.streak}</p>}
        </div>
      )}
      <div className="kahoot-answers">
        {question.answers.map((answer, index) => {
          const meta = ANSWER_META[index] || ANSWER_META[0];
          const isSelected = selectedIndex === index;
          const className = [
            "kahoot-answer",
            revealed && answer.correct ? "is-correct" : "",
            revealed && !answer.correct ? "is-dim" : "",
            isSelected ? "is-selected" : "",
          ]
            .filter(Boolean)
            .join(" ");
          const content = (
            <>
              <Shape type={meta.shape} />
              <span>{answer.text}</span>
              {revealed && answer.correct && (
                <em className="kahoot-answer-tag">Correct</em>
              )}
              {revealed && isSelected && !answer.correct && (
                <em className="kahoot-answer-tag">Your answer</em>
              )}
            </>
          );

          if (!interactive) {
            return (
              <div
                key={`${question.prompt}-${index}`}
                className={className}
                style={{ background: meta.color }}
              >
                {content}
              </div>
            );
          }

          return (
            <button
              key={`${question.prompt}-${index}`}
              type="button"
              className={className}
              style={{ background: meta.color }}
              disabled={locked}
              onClick={() => onSelect(index)}
            >
              {content}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function Leaderboard({ players, youId, featured }) {
  const ordered = [...players].sort(
    (a, b) => a.rank - b.rank || a.username.localeCompare(b.username)
  );
  const podium = featured
    ? [
        { player: ordered[1], place: 2 },
        { player: ordered[0], place: 1 },
        { player: ordered[2], place: 3 },
      ]
    : [];

  return (
    <section className={`kahoot-leaderboard ${featured ? "is-final" : ""}`}>
      {featured && (
        <div className="kahoot-podium">
          {podium.map((slot, index) =>
            slot.player ? (
              <div
                key={slot.player.id}
                className={`kahoot-podium-slot place-${slot.place} ${
                  slot.player.id === youId ? "is-you" : ""
                }`}
              >
                <div className="kahoot-place">{slot.place}</div>
                <div className="kahoot-podium-name">{slot.player.username}</div>
                <div className="kahoot-podium-score">{slot.player.score}</div>
              </div>
            ) : (
              <div
                key={`empty-${index}`}
                className={`kahoot-podium-slot place-${slot.place} is-empty`}
              />
            )
          )}
        </div>
      )}
      <ol className="kahoot-standings">
        {ordered.map((player) => (
          <li
            key={player.id}
            className={player.id === youId ? "is-you" : ""}
          >
            <span className="kahoot-standing-rank">{player.rank}</span>
            <span className="kahoot-standing-name">{player.username}</span>
            {player.lastPoints != null && (
              <span className="kahoot-standing-delta">
                {player.correct ? `+${player.lastPoints}` : player.timedOut ? "—" : "+0"}
              </span>
            )}
            <span className="kahoot-standing-score">{player.score}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function PlayerChips({ players }) {
  if (!players.length) {
    return <p className="kahoot-waiting">Waiting for players…</p>;
  }
  return (
    <ul className="kahoot-chips">
      {players.map((player) => (
        <li key={player.id}>{player.username}</li>
      ))}
    </ul>
  );
}
