#!/bin/sh
# Idempotent topic provisioning for the Resolve Kafka pipeline.
#
# Creates the documented main domain-event topics (6 partitions each) and
# matching dead-letter-queue topics (1 partition each) per the contract in
# Resolve_Documentation/Contracts/kafka.md.
#
# Safe to re-run: existing topics are skipped.
#
# When run inside the docker-compose kafka-init container (network_mode:
# service:redpanda), localhost:9092 reaches the broker directly.
# When run standalone via `docker exec resolve-kafka /bin/sh /create-topics.sh`,
# the same applies because it executes inside the Redpanda container.

set -e

PARTITIONS="${KAFKA_TOPIC_PARTITIONS:-6}"
RETENTION_MS="${KAFKA_TOPIC_RETENTION_MS:-604800000}"
DLQ_RETENTION_MS="${KAFKA_DLQ_RETENTION_MS:-2592000000}"

echo "=== Provisioning Resolve Kafka topics ==="
echo ""

# ---------------------------------------------------------------------------
# Main domain-event topics
#   Partition key: aggregate_id for per-aggregate ordering.
#   Main event retention is one week by default; override through the
#   integration stack environment when the local data policy changes.
# ---------------------------------------------------------------------------
echo "--- Main topics ($PARTITIONS partitions each) ---"

MAIN_TOPICS="
  resolve.organization.created
  resolve.organization.updated
  resolve.organization.statuschanged
  resolve.organization.provisioningfailed
  resolve.organization.membershipgranted
  resolve.organization.membershiprevoked
  resolve.user.created
  resolve.user.updated
  resolve.user.statuschanged
  resolve.user.invitationrequested
  resolve.user.roleassigned
  resolve.user.rolerevoked
  resolve.team.created
  resolve.team.updated
  resolve.team.archived
  resolve.team.memberadded
  resolve.team.memberremoved
  resolve.case.created
  resolve.case.updated
  resolve.case.assigned
  resolve.case.statuschanged
  resolve.case.resolved
  resolve.case.archived
  resolve.case.blocked
  resolve.case.unblocked
  resolve.task.created
  resolve.task.completed
  resolve.document.uploaded
  resolve.document.scanned
  resolve.approval.requested
  resolve.approval.completed
  resolve.approval.changes_requested
"

for topic in $MAIN_TOPICS; do
  if rpk topic describe "$topic" >/dev/null 2>&1; then
    echo "  $topic -- already exists, skipping"
  else
    rpk topic create "$topic" --partitions "$PARTITIONS" --replicas 1 >/dev/null
    echo "  $topic -- created ($PARTITIONS partitions)"
  fi
  rpk topic alter-config "$topic" \
    --set "cleanup.policy=delete" \
    --set "retention.ms=$RETENTION_MS" \
    --set "retention.bytes=-1" >/dev/null
done

echo ""

# ---------------------------------------------------------------------------
# Dead-letter-queue topics
#   Naming: {topic}.dlq  (per kafka.md section 5)
#   1 partition each -- DLQs are low-volume inspection queues, not throughput
#   critical.
# ---------------------------------------------------------------------------
echo "--- DLQ topics (1 partition each) ---"

DLQ_TOPICS="
  resolve.organization.created.dlq
  resolve.organization.updated.dlq
  resolve.organization.statuschanged.dlq
  resolve.organization.provisioningfailed.dlq
  resolve.organization.membershipgranted.dlq
  resolve.organization.membershiprevoked.dlq
  resolve.user.created.dlq
  resolve.user.updated.dlq
  resolve.user.statuschanged.dlq
  resolve.user.invitationrequested.dlq
  resolve.user.roleassigned.dlq
  resolve.user.rolerevoked.dlq
  resolve.team.created.dlq
  resolve.team.updated.dlq
  resolve.team.archived.dlq
  resolve.team.memberadded.dlq
  resolve.team.memberremoved.dlq
  resolve.case.created.dlq
  resolve.case.updated.dlq
  resolve.case.assigned.dlq
  resolve.case.statuschanged.dlq
  resolve.case.resolved.dlq
  resolve.case.archived.dlq
  resolve.case.blocked.dlq
  resolve.case.unblocked.dlq
  resolve.task.created.dlq
  resolve.task.completed.dlq
  resolve.document.uploaded.dlq
  resolve.document.scanned.dlq
  resolve.approval.requested.dlq
  resolve.approval.completed.dlq
  resolve.approval.changes_requested.dlq
"

for topic in $DLQ_TOPICS; do
  if rpk topic describe "$topic" >/dev/null 2>&1; then
    echo "  $topic -- already exists, skipping"
  else
    rpk topic create "$topic" --partitions 1 --replicas 1 >/dev/null
    echo "  $topic -- created (1 partition)"
  fi
  rpk topic alter-config "$topic" \
    --set "cleanup.policy=delete" \
    --set "retention.ms=$DLQ_RETENTION_MS" \
    --set "retention.bytes=-1" >/dev/null
done

echo ""
echo "=== Topic provisioning complete ==="
echo ""
echo "Final topic list:"
rpk topic list
