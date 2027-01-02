CREATE TABLE IF NOT EXISTS youtube_audio_worker_leases (
  job_id CHAR(36) PRIMARY KEY,
  token CHAR(36) NOT NULL,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (job_id) REFERENCES youtube_audio_jobs(id) ON DELETE CASCADE
);
