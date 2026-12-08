const app = require("./app");
const env = require("./config/env");
const { runOutboxRelay } = require("./workers/outboxRelay");
const { runScanRelay } = require("./workers/scanRelay");

app.listen(env.port, () =>
{
    console.log(`document-service listening on port ${env.port}`);

    setInterval(() =>
    {
        runOutboxRelay().catch((error) =>
        {
            console.error("Outbox relay error:", error);
        });
    }, env.outboxPollIntervalMs);

    setInterval(() =>
    {
        runScanRelay().catch((error) =>
        {
            console.error("Scan relay error:", error);
        });
    }, env.scanPollIntervalMs);
});