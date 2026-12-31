-- Additive migration. Existing image, audio, video and karaoke tables are unchanged.
CREATE TABLE IF NOT EXISTS music_video_projects (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, name VARCHAR(120) NOT NULL,
  config_json JSON NOT NULL, revision INT NOT NULL DEFAULT 1, archived BOOLEAN NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_mv_owner (user_id, updated_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS music_video_assets (
  id CHAR(36) PRIMARY KEY, project_id CHAR(36) NOT NULL, user_id INT NOT NULL,
  kind VARCHAR(20) NOT NULL, name VARCHAR(180) NOT NULL, extension VARCHAR(10) NOT NULL,
  metadata_json JSON NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mv_assets (project_id, user_id),
  FOREIGN KEY (project_id) REFERENCES music_video_projects(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS music_video_jobs (
  id CHAR(36) PRIMARY KEY, project_id CHAR(36) NOT NULL, user_id INT NOT NULL,
  request_key CHAR(36) NOT NULL, kind VARCHAR(20) NOT NULL, scene_id CHAR(36) NULL,
  state VARCHAR(20) NOT NULL DEFAULT 'pending', config_json JSON NOT NULL, result_json JSON NULL, progress_json JSON NULL,
  error VARCHAR(500) NULL, submitted_at TIMESTAMP NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_mv_request (user_id, request_key), INDEX idx_mv_jobs (state, created_at),
  INDEX idx_mv_job_project (project_id, user_id),
  FOREIGN KEY (project_id) REFERENCES music_video_projects(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
