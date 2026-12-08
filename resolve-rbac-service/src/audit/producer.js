const { Kafka } = require('kafkajs');
const config = require('../config');

let producer;
let connected = false;

function getProducer() {
  if (producer) return producer;
  if (config.audit.kafkaBrokers.length === 0) {
    throw new Error('KAFKA_BOOTSTRAP_SERVERS is required to publish audit events');
  }
  producer = new Kafka({
    clientId: config.audit.kafkaClientId,
    brokers: config.audit.kafkaBrokers,
  }).producer();
  return producer;
}

async function publish(topic, key, payload) {
  const client = getProducer();
  if (!connected) {
    await client.connect();
    connected = true;
  }
  await client.send({
    topic,
    messages: [{ key, value: JSON.stringify(payload) }],
  });
}

async function disconnect() {
  if (!producer || !connected) return;
  await producer.disconnect();
  connected = false;
  producer = undefined;
}

module.exports = { publish, disconnect };
