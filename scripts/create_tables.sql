CREATE DATABASE IF NOT EXISTS image_restore;
USE image_restore;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'user',
  force_password_change TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'user';
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS force_password_change TINYINT(1) NOT NULL DEFAULT 0;
UPDATE users
SET role = 'user'
WHERE role IS NULL OR role = '';

CREATE TABLE IF NOT EXISTS user_sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token TEXT NOT NULL,
  is_revoked TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS albums (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  cover_image_id INT NULL,
  cover_mode VARCHAR(16) NOT NULL DEFAULT 'auto',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_album_user_name (user_id, name),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS images (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  album_id INT NULL,
  original_name VARCHAR(255) NOT NULL,
  caption TEXT NULL,
  icon_path TEXT NULL,
  original_path TEXT NOT NULL,
  current_path TEXT NOT NULL,
  is_shared TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (album_id) REFERENCES albums(id) ON DELETE SET NULL
);

ALTER TABLE images
  ADD COLUMN IF NOT EXISTS is_shared TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE images
  ADD COLUMN IF NOT EXISTS caption TEXT NULL;
ALTER TABLE images
  ADD COLUMN IF NOT EXISTS icon_path TEXT NULL;
ALTER TABLE images
  ADD COLUMN IF NOT EXISTS album_id INT NULL;

CREATE TABLE IF NOT EXISTS image_versions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  image_id INT NOT NULL,
  version_num INT NOT NULL,
  file_path TEXT NOT NULL,
  is_shared TINYINT(1) NOT NULL DEFAULT 0,
  operations_json JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_image_version (image_id, version_num),
  FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE
);

ALTER TABLE image_versions
  ADD COLUMN IF NOT EXISTS is_shared TINYINT(1) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS private_slideshows (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  config_json JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_private_slideshows_user (user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

ALTER TABLE images ADD COLUMN IF NOT EXISTS is_favorite TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE images ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;

CREATE TABLE IF NOT EXISTS audio_remix_projects (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, name VARCHAR(120) NOT NULL,
  config_json JSON NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_remix_user (user_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audio_voice_references (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, name VARCHAR(80) NOT NULL,
  seconds FLOAT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_voice_user (user_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audio_remix_transcriptions (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, project_id CHAR(36) NOT NULL,
  request_key CHAR(36) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'pending',
  source_slot VARCHAR(16) NOT NULL, source_file VARCHAR(80) NOT NULL, source_name VARCHAR(160) NOT NULL,
  language VARCHAR(12) NOT NULL, model VARCHAR(40) NOT NULL DEFAULT 'whisper-medium', result_json JSON NULL, error TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, submitted_at TIMESTAMP NULL,
  UNIQUE KEY uq_transcription_request (user_id,request_key), INDEX idx_transcription_state (state),
  INDEX idx_transcription_project (project_id,created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES audio_remix_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audio_remix_separations (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, project_id CHAR(36) NOT NULL,
  request_key CHAR(36) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'pending',
  source_slot VARCHAR(16) NOT NULL, source_file VARCHAR(80) NOT NULL, source_name VARCHAR(160) NOT NULL,
  model VARCHAR(40) NOT NULL DEFAULT 'demucs', result_json JSON NULL, error TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, submitted_at TIMESTAMP NULL,
  UNIQUE KEY uq_separation_request (user_id,request_key), INDEX idx_separation_state (state),
  INDEX idx_separation_project (project_id,created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES audio_remix_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audio_remix_arrangements (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, project_id CHAR(36) NOT NULL,
  request_key CHAR(36) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'pending',
  source_slot VARCHAR(16) NOT NULL, source_file VARCHAR(80) NOT NULL, source_name VARCHAR(160) NOT NULL,
  config_json JSON NOT NULL, result_json JSON NULL, error TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, submitted_at TIMESTAMP NULL,
  UNIQUE KEY uq_arrangement_request (user_id,request_key), INDEX idx_arrangement_state (state),
  INDEX idx_arrangement_project (project_id,created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES audio_remix_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audio_generations (
  id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, request_key CHAR(36) NOT NULL,
  state VARCHAR(20) NOT NULL DEFAULT 'pending', config_json JSON NOT NULL,
  share_token CHAR(64) NULL, error TEXT NULL, submitted_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_audio_request (user_id, request_key), UNIQUE KEY uq_audio_share (share_token),
  INDEX idx_audio_user (user_id, created_at), INDEX idx_audio_state (state, created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
