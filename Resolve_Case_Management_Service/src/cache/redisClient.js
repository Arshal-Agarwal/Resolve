const Redis = require("ioredis");
const env = require("../config/env");

let client;

function getRedisClient() {
    if (!client) {
        client = new Redis(env.redisUrl, {
            maxRetriesPerRequest: 1,
            enableOfflineQueue: false,
            retryStrategy: (attempt) => Math.min(attempt * 100, 1000)
        });
    }
    return client;
}

async function closeRedisClient() {
    if (!client) {
        return;
    }
    const existing = client;
    client = undefined;
    await existing.quit();
}

module.exports = { getRedisClient, closeRedisClient };
