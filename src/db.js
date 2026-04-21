import sqlite3 from 'sqlite3';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dbPath = join(__dirname, '../database.sqlite');

const db = new sqlite3.Database(dbPath);

export const initDB = () => {
    return new Promise((resolve, reject) => {
        db.serialize(() => {
            // Users table: stores lead info and state
            db.run(`CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT,
                state TEXT DEFAULT 'START',
                course_interest TEXT,
                experience_level TEXT,
                timeline TEXT,
                country TEXT,
                accommodation_preference TEXT,
                teaching_experience TEXT,
                last_interaction DATETIME DEFAULT CURRENT_TIMESTAMP,
                enrolled BOOLEAN DEFAULT 0,
                nurture_mode BOOLEAN DEFAULT 0,
                handover_mode BOOLEAN DEFAULT 0
            )`, (err) => {
                if (err) reject(err);

                // Messages table: for the dashboard
                db.run(`CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT,
                    sender TEXT,
                    content TEXT,
                    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
                )`, (err) => {
                    if (err) reject(err);

                    // Settings table
                    db.run(`CREATE TABLE IF NOT EXISTS settings (
                        key TEXT PRIMARY KEY,
                        value TEXT
                    )`, (err) => {
                        if (err) reject(err);

                        // Seed default settings if empty
                        db.get('SELECT COUNT(*) as count FROM settings', (err, row) => {
                            if (row && row.count === 0) {
                                const defaults = [
                                    ['SCHOOL_NAME', 'Patanjali International Yoga Foundation'],
                                    ['ADMIN_PHONE_NUMBER', '+917010905730'],
                                    ['DEPOSIT_LINK_200H', 'https://rzp.io/l/yoga200h'],
                                    ['DEPOSIT_LINK_300H', 'https://rzp.io/l/yoga300h'],
                                    ['DEPOSIT_LINK_RETREAT', 'https://rzp.io/l/yogaretreat']
                                ];
                                const stmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
                                defaults.forEach(d => stmt.run(d));
                                stmt.finalize();
                            }
                            resolve();
                        });
                    });
                });
            });
        });
    });
};

export const getUser = (id) => {
    return new Promise((resolve, reject) => {
        db.get('SELECT * FROM users WHERE id = ?', [id], (err, row) => {
            if (err) reject(err);
            resolve(row);
        });
    });
};

export const createUser = (id, name) => {
    return new Promise((resolve, reject) => {
        db.run('INSERT INTO users (id, name) VALUES (?, ?)', [id, name], (err) => {
            if (err) reject(err);
            resolve();
        });
    });
};

export const updateUser = (id, fields) => {
    const keys = Object.keys(fields);
    const values = Object.values(fields);
    const setClause = keys.map(key => `${key} = ?`).join(', ');

    return new Promise((resolve, reject) => {
        db.run(`UPDATE users SET ${setClause}, last_interaction = CURRENT_TIMESTAMP WHERE id = ?`, [...values, id], (err) => {
            if (err) reject(err);
            resolve();
        });
    });
};

export const logMessage = (userId, sender, content) => {
    return new Promise((resolve, reject) => {
        db.run('INSERT INTO messages (user_id, sender, content) VALUES (?, ?, ?)', [userId, sender, content], (err) => {
            if (err) reject(err);
            resolve();
        });
    });
};

export const getMessages = (userId) => {
    return new Promise((resolve, reject) => {
        db.all('SELECT * FROM messages WHERE user_id = ? ORDER BY timestamp ASC', [userId], (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
};

export const getAllLeads = () => {
    return new Promise((resolve, reject) => {
        db.all('SELECT * FROM users ORDER BY last_interaction DESC', (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
};

export const getSettings = () => {
    return new Promise((resolve, reject) => {
        db.all('SELECT * FROM settings', (err, rows) => {
            if (err) reject(err);
            const settingsObject = {};
            rows.forEach(r => settingsObject[r.key] = r.value);
            resolve(settingsObject);
        });
    });
};

export const updateSettings = (key, value) => {
    return new Promise((resolve, reject) => {
        db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value], (err) => {
            if (err) reject(err);
            resolve();
        });
    });
};

export default {
    initDB,
    getUser,
    createUser,
    updateUser,
    logMessage,
    getMessages,
    getAllLeads,
    getSettings,
    updateSettings
};
