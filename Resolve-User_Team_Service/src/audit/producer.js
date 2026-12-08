const { Kafka } = require('kafkajs');

let producer;
let connected = false;

function getProducer() {
  if (producer) return producer;
  const brokers = (process.env.KAFKA_BOOTSTRAP_SERVERS || '')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
  if (brokers.length === 0) throw new Error('KAFKA_BOOTSTRAP_SERVERS is required to publish audit events');
  producer = new Kafka({
    clientId: process.env.KAFKA_CLIENT_ID || 'user-team-service',
    brokers,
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
