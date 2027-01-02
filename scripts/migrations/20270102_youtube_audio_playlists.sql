CREATE TABLE IF NOT EXISTS youtube_audio_playlists (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, request_key CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL, tracks_json JSON NOT NULL, revision INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_yta_playlist_request (user_id,request_key),
  INDEX idx_yta_playlist_owner (user_id,updated_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
