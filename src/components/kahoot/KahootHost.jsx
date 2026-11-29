import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { KahootShell, Leaderboard, PlayerChips, QuestionStage } from "./shared";
import { SCORING_BLURB, api, currentUser, playJoinUrl, useKahootSession } from "./api";

function KahootHost() {
  const { code: rawCode } = useParams();
  const code = (rawCode || "").toUpperCase();
  const { userId } = currentUser();
  const { session, error, reload } = useKahootSession(code, { hostUserId: userId });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState("");
  const joinUrl = playJoinUrl(code);

  const control = async (action) => {
    setBusy(true);
    setActionError("");
    try {
      await api(`/kahoot/sessions/${code}/${action}`, {
        method: "POST",
        body: JSON.stringify({ host_user_id: userId }),
      });
      await reload();
    } catch (err) {
      setActionError(err.message || "Could not update the game");
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (label, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch (err) {
      setCopied("");
    }
  };

  const hasNext =
    session && session.questionNumber < session.questionCount;

  return (
    <KahootShell
      title={session ? session.title : "Host"}
      aside={session ? <span className="kahoot-phase">{session.phase}</span> : null}
    >
      {!session && !error && <p className="kahoot-status">Opening the room…</p>}
      {error && !session && (
        <div className="kahoot-panel">
          <div className="kahoot-error">{error}</div>
          <Link to="/kahoot" className="kahoot-primary">
            Back to Kahoot
          </Link>
        </div>
      )}
      {session && !session.isHost && (
        <div className="kahoot-panel">
          <p>This room belongs to {session.hostName}.</p>
          <Link to={`/kahoot/play/${code}`} className="kahoot-primary">
            Join as a player
          </Link>
        </div>
      )}
      {session && session.isHost && session.phase === "lobby" && (
        <section className="kahoot-lobby">
          <p className="kahoot-kicker">Join this game</p>
          <div className="kahoot-code">{code}</div>
          <p className="kahoot-join-url">{joinUrl}</p>
          <div className="kahoot-qr">
            <QRCodeSVG value={joinUrl} size={220} includeMargin />
          </div>
          <div className="kahoot-lobby-actions">
            <button
              type="button"
              className="kahoot-secondary"
              onClick={() => copyText("code", code)}
            >
              {copied === "code" ? "Copied" : "Copy code"}
            </button>
            <button
              type="button"
              className="kahoot-secondary"
              onClick={() => copyText("link", joinUrl)}
            >
              {copied === "link" ? "Copied" : "Copy link"}
            </button>
          </div>
          <p className="kahoot-hint">
            Players open the link, scan the QR code, or enter {code} on the
            Kahoot page. They play under their login name. {SCORING_BLURB}
          </p>
          <h2>
            Players ({session.playerCount})
          </h2>
          <PlayerChips players={session.players} />
          <button
            type="button"
            className="kahoot-primary kahoot-start"
            disabled={busy || session.playerCount < 1}
            onClick={() => control("start")}
          >
            {session.playerCount < 1 ? "Waiting for players" : "Start game"}
          </button>
        </section>
      )}
      {session && session.isHost && (session.phase === "question" || session.phase === "reveal") && (
        <>
          <QuestionStage session={session} interactive={false} />
          {session.phase === "reveal" && (
            <Leaderboard players={session.players} />
          )}
        </>
      )}
      {session && session.isHost && session.phase === "leaderboard" && (
        <section className="kahoot-final">
          <h1>Leaderboard</h1>
          <Leaderboard players={session.players} featured />
          <Link to="/kahoot" className="kahoot-primary">
            Back to Kahoot
          </Link>
        </section>
      )}
      {session && session.isHost && session.phase !== "lobby" && session.phase !== "leaderboard" && (
        <div className="kahoot-controls">
          {session.phase === "question" && (
            <button
              type="button"
              className="kahoot-primary"
              disabled={busy}
              onClick={() => control("advance")}
            >
              Show answers
            </button>
          )}
          {session.phase === "reveal" && (
            <button
              type="button"
              className="kahoot-primary"
              disabled={busy}
              onClick={() => control("advance")}
            >
              {hasNext ? "Next question" : "Show leaderboard"}
            </button>
          )}
          {session.phase === "question" || (session.phase === "reveal" && hasNext) ? (
            <button
              type="button"
              className="kahoot-secondary"
              disabled={busy}
              onClick={() => control("end")}
            >
              End game
            </button>
          ) : null}
        </div>
      )}
      {actionError && <div className="kahoot-error">{actionError}</div>}
    </KahootShell>
  );
}

export default KahootHost;
