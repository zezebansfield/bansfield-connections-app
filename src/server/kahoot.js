const crypto = require("crypto");
const db = require("./database");

const QUESTION_MS = 30000;
const BASE_POINTS = 600;
const MAX_SPEED_BONUS = 200;
const STREAK_STEP = 50;
const MAX_STREAK_STEPS = 4;
const MAX_POINTS = 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const sessions = new Map();
const joinLocks = new Set();

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });
}

function asyncRoute(handler) {
  return (req, res) => {
    Promise.resolve(handler(req, res)).catch((err) => {
      console.error(err);
      if (!res.headersSent) {
        res.status(500).json({ error: err.message || "Server error" });
      }
    });
  };
}

function send(res, status, body) {
  res.set("Cache-Control", "no-store");
  res.status(status).json(body);
}

function normalizeCode(code) {
  return String(code || "")
    .trim()
    .toUpperCase();
}

function makeCode() {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return sessions.has(code) ? makeCode() : code;
}

function pruneSessions() {
  const cutoff = Date.now() - 8 * 60 * 60 * 1000;
  for (const [code, session] of sessions) {
    if (session.createdAt < cutoff) sessions.delete(code);
  }
}

// Correct answers score 600, plus up to 200 for speed and 50 for each
// extra correct answer in a row (max +200). The question cap is 1000.
function pointsFor(elapsedMs, streak) {
  const elapsed = Math.min(QUESTION_MS, Math.max(0, elapsedMs));
  const speedRatio = 1 - elapsed / QUESTION_MS;
  const speedBonus = Math.round(MAX_SPEED_BONUS * speedRatio);
  const streakBonus =
    Math.min(Math.max(streak - 1, 0), MAX_STREAK_STEPS) * STREAK_STEP;
  const total = Math.min(MAX_POINTS, BASE_POINTS + speedBonus + streakBonus);
  return { total, speedBonus, streakBonus, base: BASE_POINTS };
}

function cleanBanner(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string") {
    throw Object.assign(new Error("Banner image is invalid"), { status: 400 });
  }
  const banner = value.trim();
  if (!banner) return null;
  const allowed =
    banner.startsWith("data:image/") || /^https?:\/\//i.test(banner);
  if (!allowed) {
    throw Object.assign(
      new Error("Banner must be an uploaded image or an http(s) URL"),
      { status: 400 }
    );
  }
  if (banner.length > 1500000) {
    throw Object.assign(new Error("Banner image is too large"), {
      status: 400,
    });
  }
  return banner;
}

function validateQuiz(body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const creatorId = Number(body.creator_id);
  const questions = Array.isArray(body.questions) ? body.questions : null;

  if (!title || title.length > 80) {
    throw Object.assign(new Error("Quiz title is required (80 characters max)"), {
      status: 400,
    });
  }
  if (!Number.isInteger(creatorId) || creatorId <= 0) {
    throw Object.assign(new Error("You must be logged in to create a quiz"), {
      status: 400,
    });
  }
  if (!questions || questions.length < 1 || questions.length > 30) {
    throw Object.assign(new Error("Add between 1 and 30 questions"), {
      status: 400,
    });
  }

  const cleaned = questions.map((question, index) => {
    const prompt =
      question && typeof question.prompt === "string" ? question.prompt.trim() : "";
    if (!prompt || prompt.length > 300) {
      throw Object.assign(
        new Error(`Question ${index + 1} needs a prompt (300 characters max)`),
        { status: 400 }
      );
    }
    const answers = Array.isArray(question.answers) ? question.answers : [];
    if (answers.length < 2 || answers.length > 4) {
      throw Object.assign(
        new Error(`Question ${index + 1} needs 2 to 4 answers`),
        { status: 400 }
      );
    }
    const cleanedAnswers = answers.map((answer) => {
      const text =
        answer && typeof answer.text === "string" ? answer.text.trim() : "";
      if (!text || text.length > 120) {
        throw Object.assign(
          new Error(`Every answer on question ${index + 1} needs text`),
          { status: 400 }
        );
      }
      return {
        text,
        correct: !!(answer && (answer.correct === true || answer.correct === 1)),
      };
    });
    if (cleanedAnswers.filter((answer) => answer.correct).length !== 1) {
      throw Object.assign(
        new Error(`Mark one correct answer for question ${index + 1}`),
        { status: 400 }
      );
    }
    return {
      prompt,
      bannerImage: cleanBanner(question.banner_image),
      answers: cleanedAnswers,
    };
  });

  return { title, creatorId, questions: cleaned };
}

async function loadQuiz(quizId) {
  const quiz = await get(
    `SELECT q.id, q.title, q.creator_id, u.username AS creator_name
     FROM kahoot_quizzes q
     JOIN users u ON u.id = q.creator_id
     WHERE q.id = ?`,
    [quizId]
  );
  if (!quiz) return null;

  const questions = await all(
    `SELECT id, prompt, banner_image, sort_order
     FROM kahoot_questions
     WHERE quiz_id = ?
     ORDER BY sort_order, id`,
    [quizId]
  );

  for (const question of questions) {
    const answers = await all(
      `SELECT answer_text AS text, is_correct AS correct
       FROM kahoot_answers
       WHERE question_id = ?
       ORDER BY sort_order, id`,
      [question.id]
    );
    question.answers = answers.map((answer) => ({
      text: answer.text,
      correct: !!answer.correct,
    }));
  }

  quiz.questions = questions;
  return quiz;
}

async function insertQuestions(quizId, questions) {
  const questionIds = [];
  try {
    for (let i = 0; i < questions.length; i += 1) {
      const question = questions[i];
      const questionRow = await run(
        `INSERT INTO kahoot_questions (quiz_id, prompt, banner_image, sort_order)
         VALUES (?, ?, ?, ?)`,
        [quizId, question.prompt, question.bannerImage, i]
      );
      questionIds.push(questionRow.lastID);
      for (let j = 0; j < question.answers.length; j += 1) {
        const answer = question.answers[j];
        await run(
          `INSERT INTO kahoot_answers (question_id, answer_text, is_correct, sort_order)
           VALUES (?, ?, ?, ?)`,
          [questionRow.lastID, answer.text, answer.correct ? 1 : 0, j]
        );
      }
    }
  } catch (err) {
    // Answers go with their question (ON DELETE CASCADE)
    for (const id of questionIds) {
      await run("DELETE FROM kahoot_questions WHERE id = ?", [id]).catch(() => {});
    }
    throw err;
  }
}

function maybeClose(session) {
  if (
    session.phase === "question" &&
    Date.now() >= session.startedAt + QUESTION_MS
  ) {
    closeQuestion(session);
  }
}

function closeQuestion(session) {
  if (session.phase !== "question") return;
  const question = session.questions[session.questionIndex];

  session.players.forEach((player) => {
    if (player.pending) {
      player.answerIndex = player.pending.answerIndex;
      player.answered = true;
      player.timedOut = false;
      const correct = !!question.answers[player.pending.answerIndex]?.correct;
      if (correct && player.pending.correct) {
        player.streak += 1;
        player.score += player.pending.points;
        player.lastPoints = player.pending.points;
        player.lastSpeedBonus = player.pending.speedBonus;
        player.lastStreakBonus = player.pending.streakBonus;
      } else {
        player.streak = 0;
        player.lastPoints = 0;
        player.lastSpeedBonus = 0;
        player.lastStreakBonus = 0;
      }
      player.pending = null;
    } else {
      player.answered = false;
      player.answerIndex = null;
      player.timedOut = true;
      player.streak = 0;
      player.lastPoints = 0;
      player.lastSpeedBonus = 0;
      player.lastStreakBonus = 0;
    }
  });

  session.phase = "reveal";
}

function beginQuestion(session, index) {
  session.phase = "question";
  session.questionIndex = index;
  session.startedAt = Date.now();
  session.players.forEach((player) => {
    player.pending = null;
    player.answered = false;
    player.answerIndex = null;
    player.timedOut = false;
    player.lastPoints = 0;
    player.lastSpeedBonus = 0;
    player.lastStreakBonus = 0;
  });
}

function orderedPlayers(session) {
  const sorted = [...session.players].sort(
    (a, b) => b.score - a.score || a.username.localeCompare(b.username)
  );
  let rank = 0;
  let lastScore = null;
  return sorted.map((player, index) => {
    if (player.score !== lastScore) {
      rank = index + 1;
      lastScore = player.score;
    }
    return { player, rank };
  });
}

function playerWasCorrect(session, player) {
  if (player.answerIndex == null) return false;
  const question = session.questions[session.questionIndex];
  return !!question?.answers[player.answerIndex]?.correct;
}

function present(session, { userId, hostUserId } = {}) {
  maybeClose(session);
  const ranked = orderedPlayers(session);
  const showQuestion =
    session.phase === "question" || session.phase === "reveal";
  const question = showQuestion
    ? session.questions[session.questionIndex]
    : null;
  const viewer = session.players.find(
    (player) => player.userId === Number(userId)
  );

  const players = ranked.map(({ player, rank }) => {
    const view = {
      id: player.id,
      username: player.username,
      score: player.score,
      streak: player.streak,
      rank,
      answered: session.phase === "question" ? !!player.pending : !!player.answered,
    };
    if (session.phase === "reveal") {
      view.lastPoints = player.lastPoints;
      view.timedOut = !!player.timedOut;
      view.correct = playerWasCorrect(session, player);
    }
    return view;
  });

  let you = null;
  if (viewer) {
    const rank = ranked.find((entry) => entry.player === viewer)?.rank || 0;
    const answerIndex =
      session.phase === "question"
        ? viewer.pending
          ? viewer.pending.answerIndex
          : null
        : viewer.answerIndex;
    you = {
      id: viewer.id,
      username: viewer.username,
      score: viewer.score,
      streak: viewer.streak,
      rank,
      answered: session.phase === "question" ? !!viewer.pending : !!viewer.answered,
      timedOut: !!viewer.timedOut,
      answerIndex,
      lastPoints: viewer.lastPoints || 0,
      lastSpeedBonus: viewer.lastSpeedBonus || 0,
      lastStreakBonus: viewer.lastStreakBonus || 0,
      correct: session.phase === "reveal" && playerWasCorrect(session, viewer),
    };
  }

  return {
    code: session.code,
    title: session.title,
    hostName: session.hostName,
    phase: session.phase,
    isHost: Number(hostUserId) === session.hostUserId,
    questionCount: session.questions.length,
    questionNumber: session.phase === "lobby" ? 0 : session.questionIndex + 1,
    durationMs: QUESTION_MS,
    startedAt: session.startedAt,
    serverNow: Date.now(),
    secondsLeft:
      session.phase === "question"
        ? Math.max(
            0,
            Math.ceil((session.startedAt + QUESTION_MS - Date.now()) / 1000)
          )
        : 0,
    answeredCount:
      session.phase === "question"
        ? session.players.filter((player) => player.pending).length
        : session.players.filter((player) => player.answered).length,
    playerCount: session.players.length,
    question: question
      ? {
          prompt: question.prompt,
          bannerImage: question.bannerImage || null,
          answers: question.answers.map((answer) =>
            session.phase === "question"
              ? { text: answer.text }
              : { text: answer.text, correct: answer.correct }
          ),
        }
      : null,
    players,
    you,
  };
}

function getSession(req, res) {
  const session = sessions.get(normalizeCode(req.params.code));
  if (!session) {
    send(res, 404, {
      error: "Game not found. If the server restarted, start a new game.",
    });
    return null;
  }
  return session;
}

function assertHost(session, hostUserId, res) {
  if (Number(hostUserId) !== session.hostUserId) {
    send(res, 403, { error: "Only the host can control this game" });
    return false;
  }
  return true;
}

function registerKahootRoutes(app) {
  app.get(
    "/api/kahoots",
    asyncRoute(async (req, res) => {
      const quizzes = await all(
        `SELECT q.id, q.title, q.created_at, u.username AS creator_name,
                (SELECT COUNT(*) FROM kahoot_questions WHERE quiz_id = q.id) AS question_count
         FROM kahoot_quizzes q
         JOIN users u ON u.id = q.creator_id
         ORDER BY q.created_at DESC`
      );
      res.json(quizzes);
    })
  );

  app.get(
    "/api/kahoots/:id",
    asyncRoute(async (req, res) => {
      const quizId = Number(req.params.id);
      if (!Number.isInteger(quizId) || quizId <= 0) {
        send(res, 400, { error: "Invalid quiz id" });
        return;
      }
      const quiz = await loadQuiz(quizId);
      if (!quiz) {
        send(res, 404, { error: "Quiz not found" });
        return;
      }
      send(res, 200, quiz);
    })
  );

  app.put(
    "/api/kahoots/:id",
    asyncRoute(async (req, res) => {
      const quizId = Number(req.params.id);
      if (!Number.isInteger(quizId) || quizId <= 0) {
        send(res, 400, { error: "Invalid quiz id" });
        return;
      }
      let quiz;
      try {
        quiz = validateQuiz(req.body || {});
      } catch (err) {
        send(res, err.status || 400, { error: err.message });
        return;
      }

      const existing = await get(
        "SELECT id, creator_id FROM kahoot_quizzes WHERE id = ?",
        [quizId]
      );
      if (!existing) {
        send(res, 404, { error: "Quiz not found" });
        return;
      }
      if (existing.creator_id !== quiz.creatorId) {
        send(res, 403, { error: "Only the creator can edit this quiz" });
        return;
      }

      // Insert the new questions first, then drop the old ones, so a failure
      // part-way through never leaves the quiz empty.
      const oldQuestions = await all(
        "SELECT id FROM kahoot_questions WHERE quiz_id = ?",
        [quizId]
      );
      await insertQuestions(quizId, quiz.questions);
      for (const old of oldQuestions) {
        await run("DELETE FROM kahoot_questions WHERE id = ?", [old.id]);
      }
      await run("UPDATE kahoot_quizzes SET title = ? WHERE id = ?", [
        quiz.title,
        quizId,
      ]);

      send(res, 200, { id: quizId, title: quiz.title });
    })
  );

  app.post(
    "/api/kahoots",
    asyncRoute(async (req, res) => {
      let quiz;
      try {
        quiz = validateQuiz(req.body || {});
      } catch (err) {
        send(res, err.status || 400, { error: err.message });
        return;
      }

      const creator = await get("SELECT id FROM users WHERE id = ?", [
        quiz.creatorId,
      ]);
      if (!creator) {
        send(res, 404, { error: "User not found" });
        return;
      }

      const inserted = await run(
        "INSERT INTO kahoot_quizzes (title, creator_id) VALUES (?, ?)",
        [quiz.title, quiz.creatorId]
      );
      const quizId = inserted.lastID;

      try {
        await insertQuestions(quizId, quiz.questions);
      } catch (err) {
        await run("DELETE FROM kahoot_quizzes WHERE id = ?", [quizId]);
        throw err;
      }

      send(res, 201, { id: quizId, title: quiz.title });
    })
  );

  app.post(
    "/api/kahoot/sessions",
    asyncRoute(async (req, res) => {
      pruneSessions();
      const quizId = Number(req.body?.quiz_id);
      const hostUserId = Number(req.body?.host_user_id);
      if (!Number.isInteger(quizId) || !Number.isInteger(hostUserId)) {
        send(res, 400, { error: "Choose a quiz to host" });
        return;
      }

      const host = await get("SELECT id, username FROM users WHERE id = ?", [
        hostUserId,
      ]);
      if (!host) {
        send(res, 404, { error: "User not found" });
        return;
      }

      const quiz = await loadQuiz(quizId);
      if (!quiz) {
        send(res, 404, { error: "Quiz not found" });
        return;
      }
      if (!quiz.questions.length) {
        send(res, 400, { error: "This quiz has no questions" });
        return;
      }

      const session = {
        code: makeCode(),
        quizId: quiz.id,
        title: quiz.title,
        hostUserId: host.id,
        hostName: host.username,
        phase: "lobby",
        questionIndex: 0,
        startedAt: null,
        createdAt: Date.now(),
        nextPlayerId: 1,
        players: [],
        questions: quiz.questions.map((question) => ({
          prompt: question.prompt,
          bannerImage: question.banner_image,
          answers: question.answers.map((answer) => ({
            text: answer.text,
            correct: answer.correct,
          })),
        })),
      };
      sessions.set(session.code, session);
      send(res, 201, present(session, { hostUserId: host.id }));
    })
  );

  app.get("/api/kahoot/sessions/:code", (req, res) => {
    const session = getSession(req, res);
    if (!session) return;
    send(
      res,
      200,
      present(session, {
        userId: req.query.user_id,
        hostUserId: req.query.host_user_id,
      })
    );
  });

  app.post(
    "/api/kahoot/sessions/:code/join",
    asyncRoute(async (req, res) => {
      const code = normalizeCode(req.params.code);
      const session = sessions.get(code);
      if (!session) {
        send(res, 404, {
          error: "Game not found. Check the code, or ask the host to start again.",
        });
        return;
      }

      const userId = Number(req.body?.user_id);
      if (!Number.isInteger(userId) || userId <= 0) {
        send(res, 400, { error: "Log in before joining a game" });
        return;
      }

      const lockKey = `${code}:${userId}`;
      while (joinLocks.has(lockKey)) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      joinLocks.add(lockKey);

      try {
        const user = await get("SELECT id, username FROM users WHERE id = ?", [
          userId,
        ]);
        if (!user) {
          send(res, 404, { error: "User not found" });
          return;
        }

        maybeClose(session);
        let player = session.players.find((entry) => entry.userId === user.id);
        if (!player) {
          if (session.phase !== "lobby") {
            send(res, 409, { error: "This game has already started" });
            return;
          }
          player = {
            id: session.nextPlayerId,
            userId: user.id,
            username: user.username,
            score: 0,
            streak: 0,
            pending: null,
            answered: false,
            answerIndex: null,
            timedOut: false,
            lastPoints: 0,
            lastSpeedBonus: 0,
            lastStreakBonus: 0,
          };
          session.nextPlayerId += 1;
          session.players.push(player);
        }

        send(res, 200, {
          playerId: player.id,
          username: player.username,
          code: session.code,
        });
      } finally {
        joinLocks.delete(lockKey);
      }
    })
  );

  app.post("/api/kahoot/sessions/:code/start", (req, res) => {
    const session = getSession(req, res);
    if (!session) return;
    if (!assertHost(session, req.body?.host_user_id, res)) return;
    maybeClose(session);
    if (session.phase !== "lobby") {
      send(res, 409, { error: "The game has already started" });
      return;
    }
    if (session.players.length === 0) {
      send(res, 400, { error: "Wait for at least one player to join" });
      return;
    }
    beginQuestion(session, 0);
    send(res, 200, present(session, { hostUserId: session.hostUserId }));
  });

  app.post("/api/kahoot/sessions/:code/answer", (req, res) => {
    const session = getSession(req, res);
    if (!session) return;
    maybeClose(session);
    if (session.phase !== "question") {
      send(res, 409, { error: "That question is closed" });
      return;
    }

    const userId = Number(req.body?.user_id);
    const player = session.players.find((entry) => entry.userId === userId);
    if (!player) {
      send(res, 404, { error: "You are not in this game" });
      return;
    }
    if (player.pending) {
      send(res, 409, { error: "You already answered" });
      return;
    }

    const question = session.questions[session.questionIndex];
    const answerIndex = Number(req.body?.answer_index);
    if (
      !Number.isInteger(answerIndex) ||
      answerIndex < 0 ||
      answerIndex >= question.answers.length
    ) {
      send(res, 400, { error: "Choose one of the answers" });
      return;
    }

    const correct = !!question.answers[answerIndex].correct;
    const scored = pointsFor(Date.now() - session.startedAt, player.streak + 1);
    player.pending = {
      answerIndex,
      correct,
      points: correct ? scored.total : 0,
      speedBonus: correct ? scored.speedBonus : 0,
      streakBonus: correct ? scored.streakBonus : 0,
    };
    send(res, 200, present(session, { userId }));
  });

  app.post("/api/kahoot/sessions/:code/advance", (req, res) => {
    const session = getSession(req, res);
    if (!session) return;
    if (!assertHost(session, req.body?.host_user_id, res)) return;
    maybeClose(session);

    if (session.phase === "question") {
      closeQuestion(session);
    } else if (session.phase === "reveal") {
      const nextIndex = session.questionIndex + 1;
      if (nextIndex < session.questions.length) {
        beginQuestion(session, nextIndex);
      } else {
        session.phase = "leaderboard";
      }
    } else if (session.phase === "lobby") {
      send(res, 400, { error: "Start the game first" });
      return;
    }

    send(res, 200, present(session, { hostUserId: session.hostUserId }));
  });

  app.post("/api/kahoot/sessions/:code/end", (req, res) => {
    const session = getSession(req, res);
    if (!session) return;
    if (!assertHost(session, req.body?.host_user_id, res)) return;
    if (session.phase === "question") closeQuestion(session);
    session.phase = "leaderboard";
    send(res, 200, present(session, { hostUserId: session.hostUserId }));
  });
}

module.exports = {
  registerKahootRoutes,
  pointsFor,
};
