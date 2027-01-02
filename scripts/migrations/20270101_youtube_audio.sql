CREATE TABLE IF NOT EXISTS youtube_audio_jobs (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, request_key CHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'queued',
  config_json JSON NOT NULL, result_json JSON NULL, progress_json JSON NULL,
  reserved_bytes BIGINT NOT NULL DEFAULT 0, stored_bytes BIGINT NOT NULL DEFAULT 0,
  error VARCHAR(500) NULL, consent_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_yta_request (user_id,request_key),
  INDEX idx_yta_owner (user_id,created_at), INDEX idx_yta_queue (state,created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
