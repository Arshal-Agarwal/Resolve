const { Kafka } = require("kafkajs");
const env = require("../config/env");

const kafka = new Kafka({
    clientId: env.kafkaClientId,
    brokers: env.kafkaBootstrapServers
});
const producer = kafka.producer();
let connected = false;
let connecting = null;

async function connect() {
    if (connected) return;
    if (!connecting) {
        connecting = producer.connect()
            .then(() => { connected = true; })
            .finally(() => { connecting = null; });
    }
    await connecting;
}

async function publish(topic, key, payload) {
    await connect();
    await producer.send({
        topic,
        messages: [{ key, value: JSON.stringify(payload) }]
    });
}

async function disconnect() {
    if (!connected) return;
    connected = false;
    await producer.disconnect();
}

module.exports = { connect, publish, disconnect };
