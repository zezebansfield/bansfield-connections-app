const sqlite3 = require("sqlite3").verbose();
const path = require("path");

// Create database file in server directory
const dbPath = path.join(__dirname, "bansfield_connections.db");

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error("Error opening database:", err);
    process.exit(1);
  } else {
    console.log("Connected to SQLite database at:", dbPath);
    // Enable foreign keys and WAL mode for better concurrent access
    db.run("PRAGMA foreign_keys = ON", (err) => {
      if (err) {
        console.error("Error enabling foreign keys:", err);
      }
    });
    // Enable WAL mode for better concurrency with multiple users
    db.run("PRAGMA journal_mode = WAL", (err) => {
      if (err) {
        console.error("Error enabling WAL mode:", err);
      } else {
        console.log("WAL mode enabled for better concurrent access");
      }
    });
  }
});

function initKahootTables() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS kahoot_quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      creator_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS kahoot_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      banner_image TEXT,
      sort_order INTEGER NOT NULL,
      FOREIGN KEY (quiz_id) REFERENCES kahoot_quizzes(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS kahoot_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL,
      answer_text TEXT NOT NULL,
      is_correct INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL,
      FOREIGN KEY (question_id) REFERENCES kahoot_questions(id) ON DELETE CASCADE
    )`,
  ];

  return statements.reduce(
    (chain, sql) =>
      chain.then(
        () =>
          new Promise((resolve, reject) => {
            db.run(sql, (err) => (err ? reject(err) : resolve()));
          })
      ),
    Promise.resolve()
  );
}

db.initKahootTables = initKahootTables;

module.exports = db;
