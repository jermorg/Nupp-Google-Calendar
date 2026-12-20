const config = require('./config');
const { getDates } = require('./dates.js');
const { setCached, getCached } = require('./db.js');

const PORTAL_HEADERS = {
    'accept-encoding': 'gzip',
    'accept-language': 'uk',
    'content-type': 'application/json',
    'user-agent': 'Dart/3.10 (dart:io)'
};

async function getUserAccessToken() {
    const res = await fetch(config.urls.login, {
        method: 'POST',
        headers: PORTAL_HEADERS,
        body: JSON.stringify({
            username: config.user.name,
            password: config.user.password,
            app_key: config.appKey
        })
    });

    if (!res.ok) throw new Error(`Login failed with status ${res.status}`);

    const data = await res.json();

    if (!data.access_token) {
        throw new Error('Login response does not contain access_token');
    }

    return data.access_token;
}

async function getUserAccountId(token) {
    const res = await fetch(config.urls.info, {
        method: 'GET',
        headers: {
            ...PORTAL_HEADERS,
            'authorization': `Bearer ${token}`
        }
    });

    if (!res.ok) throw new Error(`Get info failed with status ${res.status}`);
    const data = await res.json();

    const selectedAccount = data.accounts.find(a => a.isSelected) || data.accounts[0];
    if (!selectedAccount) throw new Error('Account ID not found in response');

    return selectedAccount.id;
}

async function getUserCredentials(forceRefresh = false) {
    let token = await getCached('access_token');
    let accountId = await getCached('account_id');

    if (token && accountId && !forceRefresh) {
        return { token, accountId };
    }

    token = await getUserAccessToken();
    accountId = await getUserAccountId(token);

    await setCached('access_token', token);
    await setCached('account_id', String(accountId));

    return { token, accountId };
}

async function getUserSchedule(retryCount = 0) {
    const { token, accountId } = await getUserCredentials();
    const { dateStart, dateEnd } = getDates();

    try {
        const response = await fetch(config.urls.schedule, {
            method: 'POST',
            headers: {
                'authorization': `Bearer ${token}`,
                'content-type': 'application/json',
                'user-agent': 'Dart/3.10 (dart:io)',
                'accept-language': 'uk'
            },
            body: JSON.stringify({
                dateStart,
                dateEnd,
                studentId: Number(accountId)
            })
        });

        if (response.status === 401 && retryCount < 1) {
            console.warn('[WARN] 401 Unauthorized. Try update token...');

            await getUserCredentials(true);
            return await getUserSchedule(retryCount + 1);
        }

        if (!response.ok) {
            throw new Error(`[ERROR] Schedule status: ${response.status}`);
        }

        return await response.json();

    } catch (error) {
        console.error('[ERROR] GET Schedule:', error.message);
        throw error;
    }
}

module.exports = { getUserSchedule, getUserCredentials };