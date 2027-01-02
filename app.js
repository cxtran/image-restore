const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const http = require('http');
const fs = require('fs');
const path = require('path');
const cookieParser = require('cookie-parser');
const dotenv = require('dotenv');
const { Server } = require('socket.io');
const db = require('./db');

if (!process.env.DB_HOST) {
  dotenv.config({ path: path.join(__dirname, '.env') });
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: true,
    credentials: true
  }
});
const PORT = process.env.PORT || 4011;
app.set('io', io);
const publicDir = path.join(__dirname, 'public');
const indexTemplatePath = path.join(publicDir, 'index.html');
const loginTemplatePath = path.join(publicDir, 'login.html');
const adminTemplatePath = path.join(publicDir, 'admin.html');
const yourImagesTemplatePath = path.join(publicDir, 'your-images.html');
const sharedImagesTemplatePath = path.join(publicDir, 'shared-images.html');
const slideshowTemplatePath = path.join(publicDir, 'slideshow.html');
const slideshowPlayerTemplatePath = path.join(publicDir, 'slideshow-player.html');
const slideshowPlayerOfflineTemplatePath = path.join(publicDir, 'slideshow-player-offline.html');

['./uploads', './data'].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

app.use(cookieParser());
app.use(cors({ origin: true, credentials: true }));
app.use(bodyParser.json({ limit: '10mb' }));
app.use(bodyParser.urlencoded({ limit: '10mb', extended: true }));

app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  setHeaders(res, filePath) {
    // Saved previews have unique filenames, so repeat visits can reuse them.
    if (/^thumb-(?:generated|restored|prepared)-/.test(path.basename(filePath))) {
      res.setHeader('Cache-Control', 'private, max-age=3600');
    }
  }
}));

app.get('/uploads/thumb-:file', require('./controllers/photoThumbnailController').createPhotoThumbnailController());

function getAssetVersion() {
  const files = [
    'index.html',
    'login.html',
    'your-images.html',
    'library.html',
    'photo-library.js',
    'photo-library.css',
    'library-groups.js',
    'shared-images.html',
    'slideshow.html',
    'slideshow-player.html',
    'slideshow-player-offline.html',
    'app.js',
    'login.js',
    'slideshow.js',
    'slideshow-builder.js',
    'slideshow-images.js',
    'image-display-size.js',
    'viewer-gestures.js',
    'workspace.js',
    'workspace.css',
    'enhancement-preview-zoom.js',
    'enhancement-preview-zoom.css',
    'slideshow-player.js',
    'slideshow-player.css',
    'slideshow-controls.js',
    'slideshow-transitions.js',
    'slideshow-sizing.js',
    'slideshow-repeat.js',
    'slideshow-player-offline.js',
    'styles.css',
    'restoration.js',
    'studio-tools.js',
    'scan-preparation.js',
    'photo-deliverables.js',
    'studio-tools-i18n.js',
    'studio-tools.css',
    'restoration-geometry.js',
    'restoration-people.js',
    'restoration.css',
    'restoration-workspace.css',
    'studio-theme.css',
    'studio-theme.js',
    'site-shell.css',
    'site-shell.js',
    'generate.html',
    'generate.js',
    'generation-models.js',
    'prompt-refinement.js',
    'prompt-assistant.js',
    'video.html',
    'video.js',
    'video.css',
    'music-video.html', 'music-video.js', 'music-video.css',
    'youtube-audio.html', 'youtube-audio.js', 'youtube-audio.css',
    'audio.html',
    'audio.js',
    'audio.css',
    'remix.html', 'remix.js', 'remix.css', 'remix-karaoke.js', 'karaoke-lines.js', 'karaoke-scene-styles.js',
    'music-workspace.css', 'music-workspace.js', 'music-templates.js', 'cover-voices.js',
    'generate.css',
    'library.css',
    'library-ui.js',
    'admin.html',
    'admin.js',
    'admin-cleanup.js',
    'admin-cleanup.css',
    'library-viewer.css',
    'library-viewer.js'
  ];
  const latestMs = files.reduce((max, file) => {
    try {
      const stat = fs.statSync(path.join(publicDir, file));
      return Math.max(max, Math.floor(stat.mtimeMs));
    } catch (_error) {
      return max;
    }
  }, 0);
  return latestMs || Date.now();
}

function serveTemplateWithVersion(templatePath, errorMessage, transform = html => html) {
  return (_req, res) => {
    fs.readFile(templatePath, 'utf8', (err, html) => {
      if (err) return res.status(500).send(errorMessage);
      const version = String(getAssetVersion());
      return res.type('html').send(transform(html).replaceAll('__ASSET_VERSION__', version));
    });
  };
}

const serveIndexWithVersion = serveTemplateWithVersion(indexTemplatePath, 'Failed to load UI');
const serveLoginWithVersion = serveTemplateWithVersion(loginTemplatePath, 'Failed to load login UI');
const serveAdminWithVersion = serveTemplateWithVersion(adminTemplatePath, 'Failed to load admin UI');
const serveYourImagesWithVersion = serveTemplateWithVersion(yourImagesTemplatePath, 'Failed to load your images UI');
const serveSharedImagesWithVersion = serveTemplateWithVersion(sharedImagesTemplatePath, 'Failed to load shared images UI');
const serveSlideshowWithVersion = serveTemplateWithVersion(slideshowTemplatePath, 'Failed to load slideshow UI');
const serveSlideshowPlayerWithVersion = serveTemplateWithVersion(slideshowPlayerTemplatePath, 'Failed to load slideshow player UI');
const serveSlideshowPlayerOfflineWithVersion = serveTemplateWithVersion(slideshowPlayerOfflineTemplatePath, 'Failed to load slideshow offline player UI');

app.get('/', serveLoginWithVersion);
app.get('/login.html', serveLoginWithVersion);
app.get('/index.html', (_req, res) => res.redirect(302, '/library.html'));
app.get('/your-images.html', (req, res) => res.redirect(302, `/library.html${req.originalUrl.slice('/your-images.html'.length)}`));
app.get('/library.html', serveTemplateWithVersion(path.join(publicDir, 'library.html'), 'Failed to load library'));
app.get('/generate.html', serveTemplateWithVersion(path.join(publicDir, 'generate.html'), 'Failed to load image generation'));
app.get('/video.html', serveTemplateWithVersion(path.join(publicDir, 'video.html'), 'Failed to load video generation'));
app.get('/music-video.html', serveTemplateWithVersion(path.join(publicDir, 'music-video.html'), 'Failed to load Music Video Studio'));
app.get('/audio.html', serveTemplateWithVersion(path.join(publicDir, 'audio.html'), 'Failed to load music and sound'));
app.get('/youtube-audio.html', serveTemplateWithVersion(path.join(publicDir, 'youtube-audio.html'), 'Failed to load audio downloader'));
app.get('/remix.html', serveTemplateWithVersion(path.join(publicDir, 'remix.html'), 'Failed to load remix workspace'));
app.get('/photo-tools.html', serveTemplateWithVersion(yourImagesTemplatePath, 'Failed to load photo tools', html =>
  html.replace('<body class="page-your">', '<body class="page-your page-photo-tools">')
    .replace('<title>Photokia Creative</title>', '<title>Restore image · Photokia Creative</title>')));
app.get('/shared-images.html', serveSharedImagesWithVersion);
app.get('/slideshow.html', serveSlideshowWithVersion);
app.get('/slideshow-player.html', serveSlideshowPlayerWithVersion);
app.get('/slideshow-player-offline.html', serveSlideshowPlayerOfflineWithVersion);
app.get('/admin.html', serveAdminWithVersion);
app.use(express.static(publicDir));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/images', require('./routes/images'));
app.use('/api/generations', require('./routes/generations'));
app.use('/api/videos', require('./routes/videos'));
const musicVideoRouter = require('./routes/musicVideos').createMusicVideoRouter();
app.use('/api/music-videos', musicVideoRouter);
app.use('/api/youtube-audio', require('./routes/youtubeAudio').createYoutubeAudioRouter({studio:musicVideoRouter.studio}));
app.use('/internal/youtube-audio-worker', require('./routes/youtubeAudioRemote').createYoutubeAudioRemoteRouter());
app.use('/api/audio', require('./routes/audio'));
app.use('/api/batches', require('./routes/batches'));
app.use('/api/reviews', require('./routes/reviews'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/slideshow', require('./routes/slideshow'));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

io.on('connection', (socket) => {
  socket.emit('socket-ready', { socketId: socket.id });
});

async function ensureRoleColumn() {
  const [rows] = await db.query("SHOW COLUMNS FROM users LIKE 'role'");
  if (rows.length === 0) {
    await db.query("ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'user'");
  }
  await db.query("UPDATE users SET role = 'user' WHERE role IS NULL OR role = ''");
}

async function ensureForcePasswordColumn() {
  const [rows] = await db.query("SHOW COLUMNS FROM users LIKE 'force_password_change'");
  if (rows.length === 0) {
    await db.query('ALTER TABLE users ADD COLUMN force_password_change TINYINT(1) NOT NULL DEFAULT 0');
  }
}

async function ensureImageSharedColumn() {
  const [rows] = await db.query("SHOW COLUMNS FROM images LIKE 'is_shared'");
  if (rows.length === 0) {
    await db.query('ALTER TABLE images ADD COLUMN is_shared TINYINT(1) NOT NULL DEFAULT 0');
  }
}

async function ensureImageCaptionColumn() {
  const [rows] = await db.query("SHOW COLUMNS FROM images LIKE 'caption'");
  if (rows.length === 0) {
    await db.query('ALTER TABLE images ADD COLUMN caption TEXT NULL');
  }
}

async function ensureImageIconColumn() {
  const [rows] = await db.query("SHOW COLUMNS FROM images LIKE 'icon_path'");
  if (rows.length === 0) {
    await db.query('ALTER TABLE images ADD COLUMN icon_path TEXT NULL');
  }
}

async function ensureImageVersionSharedColumn() {
  const [rows] = await db.query("SHOW COLUMNS FROM image_versions LIKE 'is_shared'");
  if (rows.length === 0) {
    await db.query('ALTER TABLE image_versions ADD COLUMN is_shared TINYINT(1) NOT NULL DEFAULT 0');
  }
}

async function ensureAlbumsTable() {
  await db.query(
    `CREATE TABLE IF NOT EXISTS albums (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      name VARCHAR(100) NOT NULL,
      cover_image_id INT NULL,
      cover_mode VARCHAR(16) NOT NULL DEFAULT 'auto',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_album_user_name (user_id, name),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`
  );
  const [columns] = await db.query("SHOW COLUMNS FROM albums LIKE 'cover_image_id'");
  if (!columns.length) await db.query('ALTER TABLE albums ADD COLUMN cover_image_id INT NULL');
  const [coverModes] = await db.query("SHOW COLUMNS FROM albums LIKE 'cover_mode'");
  if (!coverModes.length) await db.query("ALTER TABLE albums ADD COLUMN cover_mode VARCHAR(16) NOT NULL DEFAULT 'auto'");
}

async function ensureImageAlbumColumn() {
  const [rows] = await db.query("SHOW COLUMNS FROM images LIKE 'album_id'");
  if (rows.length === 0) {
    await db.query('ALTER TABLE images ADD COLUMN album_id INT NULL');
  }
}

async function ensureImageGenerationsTable() {
  await db.query(`CREATE TABLE IF NOT EXISTS image_generations (
    id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, request_key CHAR(36) NOT NULL,
    state VARCHAR(20) NOT NULL DEFAULT 'queued', config_json JSON NOT NULL,
    image_id INT NULL, error TEXT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_generation_request (user_id, request_key),
    INDEX idx_generation_user (user_id, created_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE SET NULL
  )`);
}

async function ensurePrivateSlideshowsTable() {
  await db.query(
    `CREATE TABLE IF NOT EXISTS private_slideshows (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      name VARCHAR(120) NOT NULL,
      config_json JSON NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_private_slideshows_user (user_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`
  );
}

async function ensureVideoGenerationsTable() {
  await db.query(`CREATE TABLE IF NOT EXISTS video_generations (
    id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, request_key CHAR(36) NOT NULL,
    state VARCHAR(20) NOT NULL DEFAULT 'queued', config_json JSON NOT NULL,
    error TEXT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_video_request (user_id, request_key),
    INDEX idx_video_user (user_id, created_at),
    INDEX idx_video_state (state, created_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
}

async function bootstrap() {
  try {
    const youtubeAudioMigration = fs.readFileSync(path.join(__dirname, 'scripts/migrations/20270101_youtube_audio.sql'), 'utf8');
    for (const statement of youtubeAudioMigration.split(';').map(s => s.trim()).filter(Boolean)) await db.query(statement);
    const youtubeRemoteMigration = fs.readFileSync(path.join(__dirname, 'scripts/migrations/20270102_youtube_audio_remote.sql'), 'utf8');
    for (const statement of youtubeRemoteMigration.split(';').map(s => s.trim()).filter(Boolean)) await db.query(statement);
    const youtubePlaylistsMigration = fs.readFileSync(path.join(__dirname, 'scripts/migrations/20270102_youtube_audio_playlists.sql'), 'utf8');
    for (const statement of youtubePlaylistsMigration.split(';').map(s => s.trim()).filter(Boolean)) await db.query(statement);
    const musicVideoMigration = fs.readFileSync(path.join(__dirname, 'scripts/migrations/20261230_music_video.sql'), 'utf8');
    for (const statement of musicVideoMigration.replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)) await db.query(statement);
    await db.query(`CREATE TABLE IF NOT EXISTS audio_remix_projects (
      id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, name VARCHAR(120) NOT NULL,
      config_json JSON NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_remix_user (user_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS audio_remix_transcriptions (
      id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, project_id CHAR(36) NOT NULL,
      request_key CHAR(36) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'pending',
      source_slot VARCHAR(16) NOT NULL, source_file VARCHAR(80) NOT NULL, source_name VARCHAR(160) NOT NULL,
      language VARCHAR(12) NOT NULL, model VARCHAR(40) NOT NULL DEFAULT 'whisper-medium', result_json JSON NULL, error TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, submitted_at TIMESTAMP NULL,
      UNIQUE KEY uq_transcription_request (user_id,request_key), INDEX idx_transcription_state (state),
      INDEX idx_transcription_project (project_id,created_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES audio_remix_projects(id) ON DELETE CASCADE
    )`);
    const [transcriptionColumns]=await db.query("SHOW COLUMNS FROM audio_remix_transcriptions LIKE 'model'");
    if(!transcriptionColumns.length)await db.query("ALTER TABLE audio_remix_transcriptions ADD COLUMN model VARCHAR(40) NOT NULL DEFAULT 'whisper-medium' AFTER language");
    await db.query(`CREATE TABLE IF NOT EXISTS audio_remix_separations (
      id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, project_id CHAR(36) NOT NULL,
      request_key CHAR(36) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'pending',
      source_slot VARCHAR(16) NOT NULL, source_file VARCHAR(80) NOT NULL, source_name VARCHAR(160) NOT NULL,
      model VARCHAR(40) NOT NULL DEFAULT 'demucs', result_json JSON NULL, error TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, submitted_at TIMESTAMP NULL,
      UNIQUE KEY uq_separation_request (user_id,request_key), INDEX idx_separation_state (state),
      INDEX idx_separation_project (project_id,created_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES audio_remix_projects(id) ON DELETE CASCADE
    )`);
    const [separationColumns]=await db.query("SHOW COLUMNS FROM audio_remix_separations LIKE 'model'");
    if(!separationColumns.length)await db.query("ALTER TABLE audio_remix_separations ADD COLUMN model VARCHAR(40) NOT NULL DEFAULT 'demucs' AFTER source_name");
    await db.query(`CREATE TABLE IF NOT EXISTS audio_remix_arrangements (
      id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, project_id CHAR(36) NOT NULL,
      request_key CHAR(36) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'pending',
      source_slot VARCHAR(16) NOT NULL, source_file VARCHAR(80) NOT NULL, source_name VARCHAR(160) NOT NULL,
      config_json JSON NOT NULL, result_json JSON NULL, error TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, submitted_at TIMESTAMP NULL,
      UNIQUE KEY uq_arrangement_request (user_id,request_key), INDEX idx_arrangement_state (state),
      INDEX idx_arrangement_project (project_id,created_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES audio_remix_projects(id) ON DELETE CASCADE
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS audio_remix_karaokes (
      id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, project_id CHAR(36) NOT NULL,
      request_key CHAR(36) NOT NULL, state VARCHAR(20) NOT NULL DEFAULT 'pending',
      source_file VARCHAR(80) NOT NULL, config_json JSON NOT NULL, result_json JSON NULL,
      progress INT NOT NULL DEFAULT 0, error TEXT NULL, run_token CHAR(36) NULL, lease_until TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_karaoke_request (user_id,request_key), INDEX idx_karaoke_state (state,lease_until),
      INDEX idx_karaoke_project (project_id,created_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES audio_remix_projects(id) ON DELETE CASCADE
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS audio_voice_references (
      id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, name VARCHAR(80) NOT NULL,
      seconds FLOAT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_voice_user (user_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS audio_generations (
      id CHAR(36) PRIMARY KEY, user_id INT NOT NULL, request_key CHAR(36) NOT NULL,
      state VARCHAR(20) NOT NULL DEFAULT 'pending', config_json JSON NOT NULL,
      share_token CHAR(64) NULL, error TEXT NULL, submitted_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_audio_request (user_id, request_key), UNIQUE KEY uq_audio_share (share_token),
      INDEX idx_audio_user (user_id, created_at), INDEX idx_audio_state (state, created_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`);
    await ensureRoleColumn();
    await ensureForcePasswordColumn();
    await ensureImageSharedColumn();
    await ensureImageCaptionColumn();
    await ensureImageIconColumn();
    await ensureImageVersionSharedColumn();
    await ensureAlbumsTable();
    await ensureImageAlbumColumn();
    for (const [name, definition] of [['is_favorite', 'TINYINT(1) NOT NULL DEFAULT 0'], ['deleted_at', 'DATETIME NULL']]) {
      const [columns] = await db.query('SHOW COLUMNS FROM images LIKE ?', [name]);
      if (!columns.length) await db.query(`ALTER TABLE images ADD COLUMN ${name} ${definition}`);
    }
    await ensureImageGenerationsTable();
    await ensureVideoGenerationsTable();
    await ensurePrivateSlideshowsTable();
    server.listen(PORT, () => {
      musicVideoRouter.studio.start();
      console.log(`Photokia Creative running on port ${PORT}`);
    });
  } catch (error) {
    console.error('Startup failed:', error.message);
    process.exit(1);
  }
}

bootstrap();
