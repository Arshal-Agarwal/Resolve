ALTER TABLE `organizations`
    ADD COLUMN `provisioning_status` VARCHAR(20) NOT NULL DEFAULT 'COMPLETE',
    ADD COLUMN `initial_admin_email` VARCHAR(255) NULL;

CREATE TABLE `organization_memberships` (
    `principal_user_id` CHAR(36) NOT NULL,
    `organization_id` CHAR(36) NOT NULL,
    `profile_user_id` CHAR(36) NOT NULL,
    `granted_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `revoked_at` TIMESTAMP(0) NULL,
    PRIMARY KEY (`principal_user_id`, `organization_id`),
    UNIQUE INDEX `organization_memberships_org_profile_key` (`organization_id`, `profile_user_id`),
    INDEX `idx_organization_memberships_principal` (`principal_user_id`, `revoked_at`),
    CONSTRAINT `organization_memberships_organization_id_fkey`
      FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `audit_outbox` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `organization_id` CHAR(36) NOT NULL,
    `topic` VARCHAR(255) NOT NULL,
    `aggregate_type` VARCHAR(50) NOT NULL,
    `aggregate_id` CHAR(36) NOT NULL,
    `event_type` VARCHAR(100) NOT NULL,
    `payload` JSON NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    `retry_count` INT NOT NULL DEFAULT 0,
    `available_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `claimed_at` TIMESTAMP(0) NULL,
    `published_at` TIMESTAMP(0) NULL,
    `last_error` TEXT NULL,
    `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    PRIMARY KEY (`id`),
    INDEX `idx_organization_audit_outbox_pending` (`status`, `available_at`, `created_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
