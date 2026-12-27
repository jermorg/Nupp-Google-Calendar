const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'data.db');

let db = null;
const statements = new Map();

function getDb() {
    if (!db) {
        fs.mkdirSync(DATA_DIR, { recursive: true });

        db = new DatabaseSync(DB_PATH);

        // WAL + NORMAL: менше fsync і зносу SD-карти.
        // cache_size = -1024 — обмежує кеш SQLite до 1 МБ.
        db.exec(`
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA cache_size = -1024;
            PRAGMA busy_timeout = 5000;

            CREATE TABLE IF NOT EXISTS lessons (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                userid INTEGER NOT NULL,
                schedule_id INTEGER,
                date TEXT NOT NULL,
                lesson_number INTEGER NOT NULL,
                disciplineShortName TEXT,
                typeStr TEXT,
                type INTEGER,
                classroom TEXT,
                time_start TEXT,
                time_end TEXT,
                teachersName TEXT,
                teachersNameFull TEXT,
                google_event_id TEXT,
                raw_hash TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cache (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        `);

        // Міграція для БД, створених до появи schedule_id.
        const columns = db.prepare('PRAGMA table_info(lessons)').all();
        if (!columns.some((column) => column.name === 'schedule_id')) {
            db.exec('ALTER TABLE lessons ADD COLUMN schedule_id INTEGER');
        }

        db.exec('DROP INDEX IF EXISTS idx_lessons_userid_schedule_id');
        db.exec('CREATE INDEX IF NOT EXISTS idx_lessons_userid_schedule_date_number ON lessons (userid, schedule_id, date, lesson_number)');
    }

    return db;
}

function prepare(sql) {
    let stmt = statements.get(sql);

    if (!stmt) {
        stmt = getDb().prepare(sql);
        statements.set(sql, stmt);
    }

    return stmt;
}

function initDb() {
    return getDb();
}

function getLessonsByUserId(userId) {
    return prepare('SELECT * FROM lessons WHERE userid = ?').all(userId);
}

function insertLesson(lessonData) {
    return prepare(`
        INSERT INTO lessons (
            userid,
            schedule_id,
            date,
            lesson_number,
            disciplineShortName,
            typeStr,
            type,
            classroom,
            time_start,
            time_end,
            teachersName,
            teachersNameFull,
            google_event_id,
            raw_hash
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        lessonData.userId,
        lessonData.scheduleId,
        lessonData.date,
        lessonData.number,
        lessonData.disciplineShortName,
        lessonData.typeStr,
        lessonData.type,
        lessonData.classroom,
        lessonData.timeStart,
        lessonData.timeEnd,
        lessonData.teachersName,
        lessonData.teachersNameFull,
        lessonData.googleEventId,
        lessonData.rawHash
    );
}

function updateLessonByGoogleEventId(googleEventId, lessonData) {
    return prepare(`
        UPDATE lessons SET
            schedule_id = ?,
            date = ?,
            lesson_number = ?,
            disciplineShortName = ?,
            typeStr = ?,
            type = ?,
            classroom = ?,
            time_start = ?,
            time_end = ?,
            teachersName = ?,
            teachersNameFull = ?,
            raw_hash = ?
        WHERE google_event_id = ?
    `).run(
        lessonData.scheduleId,
        lessonData.date,
        lessonData.number,
        lessonData.disciplineShortName,
        lessonData.typeStr,
        lessonData.type,
        lessonData.classroom,
        lessonData.timeStart,
        lessonData.timeEnd,
        lessonData.teachersName,
        lessonData.teachersNameFull,
        lessonData.rawHash,
        googleEventId
    );
}

function updateLessonScheduleId(id, scheduleId) {
    return prepare('UPDATE lessons SET schedule_id = ? WHERE id = ?').run(scheduleId, id);
}

function deleteLessonById(id) {
    return prepare('DELETE FROM lessons WHERE id = ?').run(id);
}

function getCached(key) {
    const row = prepare('SELECT value FROM cache WHERE key = ?').get(key);
    return row ? row.value : null;
}

function setCached(key, value) {
    prepare(`
        INSERT INTO cache (key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, value);
}

function closeDb() {
    if (!db) return;

    statements.clear();

    try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
        // Якщо чекпойнт не вдався — все одно закриваємо з'єднання.
    }

    db.close();
    db = null;
}

module.exports = {
    initDb,
    getDb,
    closeDb,
    getLessonsByUserId,
    insertLesson,
    updateLessonByGoogleEventId,
    updateLessonScheduleId,
    deleteLessonById,
    getCached,
    setCached
};