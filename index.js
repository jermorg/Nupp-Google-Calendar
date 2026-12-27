const config = require('./config');
const { getDates } = require('./dates.js');
const {
    getUserSchedule,
    getUserCredentials
} = require('./auth.js');

const {
    sendTelegramNotification,
    escapeHtml
} = require('./telegram.js');

const {
    createGoogleCalendarEvent,
    updateGoogleCalendarEvent,
    deleteGoogleCalendarEvent
} = require('./google.js');

const {
    getLessonsByUserId,
    insertLesson,
    updateLessonByGoogleEventId,
    updateLessonScheduleId,
    deleteLessonById,
    closeDb
} = require('./db.js')

let shutdownRequested = false;
let wakeSleep = null;

function requestShutdown(signal) {
    if (shutdownRequested) {
        console.warn(`[!] Отримано ${signal} повторно, аварійне завершення...`);
        process.exit(1);
    }

    shutdownRequested = true;
    console.log(`[${new Date().toLocaleTimeString()}] Отримано ${signal}. Завершення після поточної пари...`);

    if (wakeSleep) wakeSleep();
}

process.on('SIGTERM', () => requestShutdown('SIGTERM'));
process.on('SIGINT', () => requestShutdown('SIGINT'));


function buildLessonData(userId, date, number, period, rawHash) {
    return {
        userId,
        scheduleId: Number(period.r1),
        date,
        number,
        disciplineFullName: period.disciplineFullName,
        disciplineShortName: period.disciplineShortName,
        typeStr: period.typeStr,
        type: period.type,
        classroom: period.classroom,
        timeStart: period.timeStart,
        timeEnd: period.timeEnd,
        teachersName: period.teachersName,
        teachersNameFull: period.teachersNameFull,
        rawHash
    };
}

function getLegacyKey(date, lessonNumber, item) {
    return `${date}_${lessonNumber}_${item.disciplineShortName}_${item.typeStr}`;
}

function getScheduleKey(scheduleId, date, lessonNumber) {
    return `${scheduleId}_${date}_${lessonNumber}`;
}

async function syncSchedule() {
    const { accountId } = await getUserCredentials();
    const userId = Number(accountId);
    const rawSchedule = await getUserSchedule();
    const { dateStart, dateEnd } = getDates();

    if (shutdownRequested) return;

    const existingRows = getLessonsByUserId(userId);
    const existingByScheduleKey = new Map();
    const existingByLegacyKey = new Map();

    for (const row of existingRows) {
        if (row.schedule_id !== null && row.schedule_id !== undefined) {
            // r1 (schedule_id) не унікальний між датами, тому додаємо дату й номер пари.
            existingByScheduleKey.set(
                getScheduleKey(row.schedule_id, row.date, row.lesson_number),
                row
            );
        } else {
            const legacyKey = getLegacyKey(row.date, row.lesson_number, row);
            const rows = existingByLegacyKey.get(legacyKey);

            if (rows) rows.push(row);
            else existingByLegacyKey.set(legacyKey, [row]);
        }
    }

    const processedIds = new Set();

    const changes = [];

    scheduleLoop:
    for (const day of rawSchedule) {
        for (const lesson of day.lessons) {
            for (const period of lesson.periods) {
                if (shutdownRequested) break scheduleLoop;

                // r1 === 0 або disciplineId === 0 — прихований слот.
                if (!period.r1 || !period.disciplineId) continue;

                const scheduleId = Number(period.r1);
                const scheduleKey = getScheduleKey(scheduleId, day.date, lesson.number);
                const legacyKey = getLegacyKey(day.date, lesson.number, period);

                let existing = existingByScheduleKey.get(scheduleKey) || null;

                if (existing) {
                    processedIds.add(existing.id);
                } else {
                    // Fallback для записів, створених до появи schedule_id.
                    const legacyRows = existingByLegacyKey.get(legacyKey) || [];
                    existing = legacyRows.find((row) => !processedIds.has(row.id)) || null;

                    if (existing) {
                        processedIds.add(existing.id);
                        updateLessonScheduleId(existing.id, scheduleId);
                        existing.schedule_id = scheduleId;
                        existingByScheduleKey.set(scheduleKey, existing);
                    }
                }

                const currentHash = [
                    day.date,
                    lesson.number,
                    scheduleId,
                    period.disciplineFullName,
                    period.disciplineShortName,
                    period.typeStr,
                    period.type,
                    period.classroom,
                    period.timeStart,
                    period.timeEnd,
                    period.teachersName,
                    period.teachersNameFull
                ].join('|');

                if (!existing) {
                    // ----------------------------------------------------
                    // 1. ДОДАНО НОВУ ПАРУ
                    // ----------------------------------------------------

                    const lessonData = buildLessonData(userId, day.date, lesson.number, period, currentHash);

                    console.log(`[+] Додано нову пару: ${day.date} - ${period.disciplineShortName}`);
                    changes.push(`[+] <b>Додано:</b> ${day.date} [${lesson.number}]\n<b>Предмет:</b> ${escapeHtml(period.disciplineShortName)} (${escapeHtml(period.typeStr)})\n<b>Аудиторія:</b> ${escapeHtml(period.classroom || '—')}\n<b>Викладач:</b> ${escapeHtml(period.teachersName || '—')}`);
                    
                    const googleEvent = await createGoogleCalendarEvent(lessonData);

                    lessonData.googleEventId = googleEvent.id;

                    insertLesson(lessonData);

                } else if (existing.raw_hash !== currentHash) {
                    // ----------------------------------------------------
                    // 2. ОНОВЛЕННЯ ІСНУЮЧОЇ ПАРИ
                    // ----------------------------------------------------

                    const lessonData = buildLessonData(userId, day.date, lesson.number, period, currentHash);

                    const wasText = `${existing.disciplineShortName} (${existing.typeStr || '—'}) | ${existing.classroom || '—'} | ${existing.teachersName || '—'}`;
                    const isText = `${period.disciplineShortName} (${period.typeStr || '—'}) | ${period.classroom || '—'} | ${period.teachersName || '—'}`;

                    changes.push(`<b>[*] Змінено:</b> ${day.date} [${lesson.number}]\n<b>Було:</b> ${escapeHtml(wasText)}\n<b>Стало:</b> ${escapeHtml(isText)}`);

                    console.log(`[*] Оновлено пару: ${day.date} - ${period.disciplineShortName} (Знайдено зміни)`);
                    
                    await updateGoogleCalendarEvent(existing.google_event_id, lessonData);

                    lessonData.googleEventId = existing.google_event_id;

                    updateLessonByGoogleEventId(existing.google_event_id, lessonData);

                }
            }
        }
    }

    // ----------------------------------------------------
    // 3. ПАРУ ВИДАЛЕНО З РОЗКЛАДУ
    // ----------------------------------------------------
    if (!shutdownRequested) {
        for (const oldLesson of existingRows) {
            if (shutdownRequested) break;
            if (processedIds.has(oldLesson.id)) continue;

            if (oldLesson.date < dateStart || oldLesson.date > dateEnd) continue;

            console.log(`[-] Видалено пару: ${oldLesson.date} (Пара №${oldLesson.lesson_number} - ${oldLesson.disciplineShortName})`);
            changes.push(`[-] <b>Видалено:</b> ${oldLesson.date} [${oldLesson.lesson_number}]\n<b>Предмет:</b> ${escapeHtml(oldLesson.disciplineShortName)} (${escapeHtml(oldLesson.typeStr)})`);

            if (oldLesson.google_event_id) {
                await deleteGoogleCalendarEvent(oldLesson.google_event_id);
            }

            deleteLessonById(oldLesson.id);
        }
    }

    if (changes.length > 0) {
        const messageText = `<b>Зміни в розкладі:</b>\n\n` + changes.join('\n\n---\n\n');
        await sendTelegramNotification(messageText);
    }
}


function sleep(ms) {
    return new Promise((resolve) => {
        if (shutdownRequested) {
            resolve();
            return;
        }

        const timer = setTimeout(() => {
            wakeSleep = null;
            resolve();
        }, ms);

        wakeSleep = () => {
            clearTimeout(timer);
            wakeSleep = null;
            resolve();
        };
    });
}

async function runSyncCycle() {
    console.log(`[${new Date().toLocaleTimeString()}] Запуск перевірки розкладу...`);

    try {
        await syncSchedule();
        return true;
    } catch (error) {
        console.error('[!] Помилка під час синхронізації:', error.message);
        return false;
    }
}

(async () => {
    // --once: виконати одну перевірку та завершитись (для cron / systemd timer).
    if (process.argv.includes('--once')) {
        let success = false;

        try {
            success = await runSyncCycle();
            console.log(`[${new Date().toLocaleTimeString()}] Перевірка завершена.`);
        } finally {
            closeDb();
        }

        process.exitCode = success ? 0 : 1;
        return;
    }

    while (!shutdownRequested) {
        const cycleStart = Date.now();

        await runSyncCycle();

        if (shutdownRequested) break;

        console.log(`[${new Date().toLocaleTimeString()}] Перевірка завершена. Очікування наступної перевірки...`);

        // Цикл починається кожні intervalMs від старту попереднього, а не «інтервал + час роботи».
        await sleep(Math.max(0, config.intervalMs - (Date.now() - cycleStart)));
    }

    closeDb();
})();