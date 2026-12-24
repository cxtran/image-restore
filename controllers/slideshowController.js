const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const {normalize:normalizeEffect}=require('../public/slideshow-transitions');
const {normalize:normalizeRepeat}=require('../public/slideshow-repeat');

const mediaDir = path.join(__dirname, '..', 'public', 'media');
if (!fs.existsSync(mediaDir)) {
  fs.mkdirSync(mediaDir, { recursive: true });
}

const allowedExt = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, mediaDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const base = path.basename(String(file.originalname || 'track'), ext).replace(/[^\w\- ]+/g, '').trim();
    const safeBase = (base || 'track').slice(0, 80).replace(/\s+/g, '-');
    cb(null, `${Date.now()}-${safeBase}${ext}`);
  }
});

function fileFilter(_req, file, cb) {
  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  if (!allowedExt.has(ext)) {
    cb(new Error('Only audio files are allowed (.mp3, .wav, .ogg, .m4a, .aac)'));
    return;
  }
  cb(null, true);
}

const upload = multer({ storage, fileFilter });

exports.uploadMusicMiddleware = upload.single('music');

exports.listMusic = async (req, res) => {
  try {
    const files = fs.readdirSync(mediaDir, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .filter((name) => allowedExt.has(path.extname(name).toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
    const [generated] = await db.query("SELECT id, config_json FROM audio_generations WHERE user_id = ? AND state = 'saved' ORDER BY created_at DESC LIMIT 100", [req.user.id]);
    const tracks = generated.map(row => {
      const config = typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
      return { name: config.title, audio_id: row.id, url: `/api/audio/${row.id}/file` };
    });
    return res.json([...tracks, ...files.map((name) => ({
      name,
      url: `/media/${encodeURIComponent(name)}`
    }))]);
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load music list', error: error.message });
  }
};

exports.uploadMusic = async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Music file is required' });
  return res.status(201).json({
    message: 'Music uploaded',
    file: {
      name: req.file.filename,
      url: `/media/${encodeURIComponent(req.file.filename)}`
    }
  });
};

function sanitizeConfig(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const name = String(raw.name || '').trim().slice(0, 120);
  const speedSeconds = Math.max(1, Math.min(30, Number(raw.speedSeconds || 5) || 5));
  const effect = normalizeEffect(String(raw.effect));
  const transitionDuration=Math.max(150,Math.min(2000,Number(raw.transitionDuration)||650));
  const showCaption = Boolean(raw.showCaption);
  const slides = Array.isArray(raw.slides) ? raw.slides
    .filter((s) => s && typeof s === 'object' && String(s.path || '').trim())
    .map((s) => ({
      key: String(s.key || ''),
      image_id: Number(s.image_id) || null,
      version_num: Number(s.version_num) || null,
      path: String(s.path || ''),
      thumbnail_path: String(s.thumbnail_path || ''),
      name: String(s.name || ''),
      caption: String(s.caption || ''),
      owner: String(s.owner || '')
    })) : [];
  const music = Array.isArray(raw.music) ? raw.music
    .filter((m) => m && typeof m === 'object' && String(m.url || '').trim())
    .map((m) => ({
      name: String(m.name || ''),
      ...(typeof m.audio_id === 'string' && /^[a-f0-9-]{36}$/i.test(m.audio_id) ? { audio_id: m.audio_id } : {}),
      url: String(m.url || '')
    })) : [];
  return {
    name: name || 'Private Slideshow',
    speedSeconds,
    effect,
    transitionDuration,
    fitMode: ['fit','fill','native'].includes(raw.fitMode)?raw.fitMode:'fit',
    keepFraming: raw.keepFraming === undefined ? true : raw.keepFraming === true,
    ...normalizeRepeat(raw),
    showCaption,
    slides,
    music,
    cover: raw.cover?.mode === 'sample' ? {mode:'sample'} : raw.cover?.mode === 'photo' && slides.some(slide=>slide.path===raw.cover.path) ? {mode:'photo',path:raw.cover.path} : {mode:'auto'}
  };
}

exports.listPrivateSlideshows = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id, name, updated_at, JSON_LENGTH(config_json, '$.slides') AS slide_count,
              JSON_EXTRACT(config_json, '$.slides[0]') AS cover_json,
              JSON_EXTRACT(config_json, '$.cover') AS selected_cover_json
       FROM private_slideshows
       WHERE user_id = ?
       ORDER BY updated_at DESC, id DESC`,
      [req.user.id]
    );
    return res.json(rows.map((row) => {
      let cover = null;
      let coverMode = 'auto';
      try {
        const saved = typeof row.cover_json === 'string' ? JSON.parse(row.cover_json) : row.cover_json;
        if (saved?.path) cover = { path: String(saved.path), thumbnail_path: String(saved.thumbnail_path || '') };
        const selected = typeof row.selected_cover_json === 'string' ? JSON.parse(row.selected_cover_json) : row.selected_cover_json;
        if (selected?.mode==='sample') { cover=null;coverMode='sample'; }
        else if(selected?.mode==='photo'&&selected.path){cover={path:String(selected.path),thumbnail_path:String(selected.thumbnail_path||'')};coverMode='photo';}
      } catch (_) { /* Older shows can still be listed without a cover. */ }
      return {
        id: Number(row.id), name: String(row.name || ''), updated_at: row.updated_at,
        slide_count: Number(row.slide_count || 0), cover, cover_mode:coverMode
      };
    }));
  } catch (error) {
    return res.status(500).json({ message: 'Failed to list private slideshows', error: error.message });
  }
};

exports.createPrivateSlideshow = async (req, res) => {
  const config = sanitizeConfig(req.body?.config);
  if (!config.slides.length) {
    return res.status(400).json({ message: 'A slideshow needs at least one slide' });
  }
  try {
    const [insert] = await db.query(
      'INSERT INTO private_slideshows (user_id, name, config_json) VALUES (?, ?, ?)',
      [req.user.id, config.name, JSON.stringify(config)]
    );
    return res.status(201).json({ id: insert.insertId, name: config.name });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to create private slideshow', error: error.message });
  }
};

exports.getPrivateSlideshow = async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ message: 'Invalid slideshow id' });
  }
  try {
    const [rows] = await db.query(
      'SELECT id, name, config_json, updated_at FROM private_slideshows WHERE id = ? AND user_id = ? LIMIT 1',
      [id, req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ message: 'Private slideshow not found' });
    const row = rows[0];
    let parsed = null;
    try {
      parsed = typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
    } catch (_err) {
      parsed = null;
    }
    const config = sanitizeConfig(parsed);
    config.name = String(row.name || config.name || 'Private Slideshow');
    return res.json({
      id: Number(row.id),
      name: String(row.name || ''),
      updated_at: row.updated_at,
      config
    });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to load private slideshow', error: error.message });
  }
};

// Direct playback is public; management endpoints remain owner-authenticated.
exports.getPublicSlideshow = async (req,res) => {
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({message:'Invalid slideshow link'});
  try{
    const [[row]]=await db.query('SELECT name, config_json FROM private_slideshows WHERE id = ? LIMIT 1',[id]);
    if(!row)return res.status(404).json({message:'Slideshow not found'});
    const parsed=typeof row.config_json==='string'?JSON.parse(row.config_json):row.config_json;
    const config=sanitizeConfig(parsed);config.name=String(row.name||config.name);
    config.slides=config.slides.map(({path,thumbnail_path,name,caption})=>({path,thumbnail_path,name,caption}));
    config.music=config.music.map(({name,url})=>({name,url}));
    delete config.cover;
    res.set('Cache-Control','no-store');
    return res.json({config});
  }catch(error){return res.status(500).json({message:'Unable to load slideshow'});}
};

exports.deletePrivateSlideshow = async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ message: 'Invalid slideshow id' });
  }
  try {
    const [result] = await db.query(
      'DELETE FROM private_slideshows WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Private slideshow not found' });
    return res.json({ message: 'Private slideshow deleted', id });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to delete private slideshow', error: error.message });
  }
};

exports.updatePrivateSlideshow = async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ message: 'Invalid slideshow id' });
  }
  const config = sanitizeConfig(req.body?.config);
  if (!config.slides.length) {
    return res.status(400).json({ message: 'A slideshow needs at least one slide' });
  }
  try {
    const [result] = await db.query(
      "UPDATE private_slideshows SET name = ?, config_json = JSON_SET(?, '$.cover', COALESCE(JSON_EXTRACT(config_json, '$.cover'), JSON_OBJECT('mode', 'auto'))) WHERE id = ? AND user_id = ?",
      [config.name, JSON.stringify(config), id, req.user.id]
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Private slideshow not found' });
    return res.json({ message: 'Private slideshow updated', id, name: config.name });
  } catch (error) {
    return res.status(500).json({ message: 'Failed to update private slideshow', error: error.message });
  }
};

exports.updateSlideshowCover = async (req,res) => {
  const id=Number(req.params.id),mode=req.body?.mode;
  if(!Number.isSafeInteger(id)||id<1||!['auto','sample','photo'].includes(mode))return res.status(400).json({message:'Invalid slideshow cover option'});
  try{
    const [rows]=await db.query('SELECT config_json FROM private_slideshows WHERE id = ? AND user_id = ? LIMIT 1',[id,req.user.id]);
    if(!rows.length)return res.status(404).json({message:'Private slideshow not found'});
    const config=typeof rows[0].config_json==='string'?JSON.parse(rows[0].config_json):rows[0].config_json;
    let cover={mode};
    if(mode==='photo'){
      const slide=config?.slides?.find(slide=>slide.path===req.body.path);
      if(!slide)return res.status(400).json({message:'Choose a photo from this slideshow'});
      cover={mode,path:slide.path,thumbnail_path:slide.thumbnail_path||''};
    }
    const [result]=await db.query("UPDATE private_slideshows SET config_json = JSON_SET(config_json, '$.cover', JSON_EXTRACT(?, '$')) WHERE id = ? AND user_id = ?",[JSON.stringify(cover),id,req.user.id]);
    if(!result.affectedRows)return res.status(404).json({message:'Private slideshow not found'});
    return res.json({id,cover});
  }catch(error){return res.status(500).json({message:'Unable to update slideshow cover'});}
};
