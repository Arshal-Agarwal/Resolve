const Redis = require("ioredis");
const env = require("../config/env");

let client;

function getRedisClient() {
    if (!client) {
        client = new Redis(env.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
    }
    return client;
}

async function closeRedisClient() {
    if (client) {
        await client.quit();
        client = undefined;
    }
}

module.exports = { getRedisClient, closeRedisClient };
