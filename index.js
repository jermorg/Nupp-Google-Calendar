const config = require('./config');
const { getDates } = require('./dates.js');
const {
    getUserSchedule,
    getUserCredentials
} = require('./auth.js');

const {
    sendTelegramNotification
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
    deleteLessonById,
    closeDb
} = require('./db.js')


function buildLessonData(userId, date, number, period, rawHash) {
    return {
        userId,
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

async function syncSchedule() {
    const { accountId } = await getUserCredentials();
    const userId = Number(accountId);
    const rawSchedule = await getUserSchedule();
    const { dateStart, dateEnd } = getDates();
    
    const existingRows = getLessonsByUserId(userId);
    const existingMap = new Map(existingRows.map(r => [`${r.date}_${r.lesson_number}_${r.disciplineShortName}_${r.typeStr}`, r]));

    const processedKeys = new Set();

    const blockHidden = config.blockHiddenLessons;
    const changes = [];

    for (const day of rawSchedule) {
        for (const lesson of day.lessons) {
            for (const period of lesson.periods) {

                if (blockHidden && (!period.disciplineShortName || period.disciplineShortName.includes('Приховано'))) continue;

                const key = `${day.date}_${lesson.number}_${period.disciplineShortName}_${period.typeStr}`;
                processedKeys.add(key);

                const currentHash = `${period.disciplineShortName}|${period.classroom}|${period.timeStart}|${period.timeEnd}|${period.teachersName}`;
                const existing = existingMap.get(key);

                if (!existing) {
                    // ----------------------------------------------------
                    // 1. ДОДАНО НОВУ ПАРУ
                    // ----------------------------------------------------

                    const lessonData = buildLessonData(userId, day.date, lesson.number, period, currentHash);

                    console.log(`[+] Додано нову пару: ${day.date} - ${period.disciplineShortName}`);
                    changes.push(`[+] <b>Додано:</b> ${day.date} [${lesson.number}]\n<b>Предмет:</b> ${period.disciplineShortName} (${period.typeStr})\n<b>Аудиторія:</b> ${period.classroom || '—'}\n<b>Викладач:</b> ${period.teachersName || '—'}`);
                    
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

                    changes.push(`<b>[*] Змінено:</b> ${day.date} [${lesson.number}]\n<b>Було:</b> ${wasText}\n<b>Стало:</b> ${isText}`);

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
    for (const [key, oldLesson] of existingMap.entries()) {
        if (!processedKeys.has(key)) {

            if (oldLesson.date < dateStart || oldLesson.date > dateEnd) continue;

            console.log(`[-] Видалено пару: ${oldLesson.date} (Пара №${oldLesson.lesson_number} - ${oldLesson.disciplineShortName})`);
            changes.push(`[-] <b>Видалено:</b> ${oldLesson.date} [${oldLesson.lesson_number}]\n<b>Предмет:</b> ${oldLesson.disciplineShortName} (${oldLesson.typeStr})`);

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


const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

    while (true) {
        const cycleStart = Date.now();

        await runSyncCycle();

        console.log(`[${new Date().toLocaleTimeString()}] Перевірка завершена. Очікування наступної перевірки...`);

        // Цикл починається кожні intervalMs від старту попереднього, а не «інтервал + час роботи».
        await sleep(Math.max(0, config.intervalMs - (Date.now() - cycleStart)));
    }
})();