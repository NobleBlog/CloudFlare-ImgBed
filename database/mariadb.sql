CREATE TABLE IF NOT EXISTS files (
    id VARCHAR(512) PRIMARY KEY,
    value LONGTEXT NOT NULL,
    metadata JSON NOT NULL,
    file_name TEXT,
    file_type TEXT,
    file_size TEXT,
    upload_ip TEXT,
    upload_address TEXT,
    list_type TEXT,
    timestamp BIGINT,
    label TEXT,
    directory TEXT,
    channel TEXT,
    channel_name TEXT,
    tg_file_id TEXT,
    tg_chat_id TEXT,
    tg_bot_token TEXT,
    is_chunked BOOLEAN DEFAULT FALSE,
    expires_at BIGINT AS (CAST(JSON_VALUE(metadata, '$.ExpiresAt') AS SIGNED)) PERSISTENT,
    expiry_cleanup_retry_at BIGINT AS (CAST(JSON_VALUE(metadata, '$.ExpiryCleanupRetryAt') AS SIGNED)) PERSISTENT,
    INDEX idx_files_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS settings (
    `key` VARCHAR(512) PRIMARY KEY,
    value LONGTEXT NOT NULL,
    category VARCHAR(32)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;

CREATE TABLE IF NOT EXISTS index_operations (
    id VARCHAR(128) PRIMARY KEY,
    type VARCHAR(32) NOT NULL,
    timestamp BIGINT NOT NULL,
    data JSON NOT NULL,
    processed BOOLEAN DEFAULT FALSE,
    INDEX idx_index_operations_timestamp (timestamp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_nopad_bin;
