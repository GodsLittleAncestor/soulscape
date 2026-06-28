import 'dotenv/config';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = Number(process.env.PORT || 4173);
const dataDir = path.join(__dirname, 'data');
const playlistsPath = path.join(dataDir, 'playlists.json');

const neteaseHeaders = {
  Referer: 'https://music.163.com/',
  'User-Agent': 'Mozilla/5.0',
  Accept: 'application/json, text/plain, */*',
  Connection: 'close',
};
const neteaseCookieHeader = 'x-netease-cookie';

const playableUrlCache = new Map();
const searchCache = new Map();
const playableUrlCacheTtl = 1000 * 60 * 10;
const searchCacheTtl = 1000 * 60 * 5;
let browserNeteaseCookie = '';

function normalizeNeteaseCookie(value) {
  return String(value || '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/;+$/, ''))
    .filter(Boolean)
    .join('; ');
}

function readNeteaseCookie(req) {
  const raw = req.headers?.[neteaseCookieHeader];
  const headerCookie = Array.isArray(raw) ? raw[0] : String(raw || '');
  return normalizeNeteaseCookie(headerCookie || browserNeteaseCookie);
}

function createNeteaseHeaders(cookie, extraHeaders = {}) {
  const normalizedCookie = normalizeNeteaseCookie(cookie);
  return {
    ...neteaseHeaders,
    ...(normalizedCookie ? { Cookie: normalizedCookie } : {}),
    ...extraHeaders,
  };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url, options = {}, retries = 2) {
  let lastData = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const response = await fetch(url, options);
    const data = await response.json();
    lastData = data;
    if (response.ok && data?.code !== 400) return data;
    if (attempt < retries) await wait(180 * (attempt + 1));
  }
  return lastData || {};
}


async function getNeteasePlayableUrl(id, cookie = '') {
  const normalizedCookie = normalizeNeteaseCookie(cookie);
  const cacheKey = `${id}::${normalizedCookie}`;
  const cached = playableUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.url;

  const url = `https://music.163.com/api/song/enhance/player/url?id=${encodeURIComponent(id)}&ids=%5B${encodeURIComponent(id)}%5D&br=320000`;
  const data = await fetchJsonWithRetry(url, { headers: createNeteaseHeaders(normalizedCookie) });
  const playableUrl = data?.data?.[0]?.url || null;
  playableUrlCache.set(cacheKey, { url: playableUrl, expiresAt: Date.now() + playableUrlCacheTtl });
  return playableUrl;
}

function mapNeteaseSong(song) {
  const artists = song.artists || song.ar || [];
  const album = song.album || song.al || {};
  return {
    id: song.id,
    name: song.name,
    artist: artists.map((artist) => artist.name).filter(Boolean).join(' / '),
    album: album?.name || '',
    duration: song.duration || song.dt || 0,
    fee: song.fee,
  };
}

async function fetchNeteaseSearchSongs(keywords, resultLimit, cookie) {
  const upstreamLimit = Math.min(resultLimit * 5, 80);
  const body = new URLSearchParams({
    s: keywords,
    type: '1',
    offset: '0',
    total: 'true',
    limit: String(upstreamLimit),
    _: String(Date.now()),
  });

  const data = await fetchJsonWithRetry('https://music.163.com/api/search/get/web', {
    method: 'POST',
    headers: createNeteaseHeaders(cookie, {
      'Content-Type': 'application/x-www-form-urlencoded',
    }),
    body,
  });
  const primarySongs = data?.result?.songs || [];

  const fallbackUrl = new URL('https://music.163.com/api/cloudsearch/pc');
  fallbackUrl.searchParams.set('s', keywords);
  fallbackUrl.searchParams.set('type', '1');
  fallbackUrl.searchParams.set('offset', '0');
  fallbackUrl.searchParams.set('total', 'true');
  fallbackUrl.searchParams.set('limit', String(upstreamLimit));
  fallbackUrl.searchParams.set('_', String(Date.now()));
  const fallbackData = await fetchJsonWithRetry(fallbackUrl, {
    headers: createNeteaseHeaders(cookie),
  });
  const fallbackSongs = fallbackData?.result?.songs || [];
  const songsById = new Map();
  for (const song of [...primarySongs, ...fallbackSongs]) {
    if (song?.id && !songsById.has(song.id)) songsById.set(song.id, song);
  }
  return {
    songs: [...songsById.values()],
    debug: {
      primaryCode: data?.code,
      primaryCount: primarySongs.length,
      fallbackCode: fallbackData?.code,
      fallbackCount: fallbackSongs.length,
    },
  };
}

async function fetchAnonymousNeteaseSearchSongs(keywords, resultLimit) {
  const body = new URLSearchParams({
    s: keywords,
    type: '1',
    offset: '0',
    total: 'true',
    limit: String(Math.min(resultLimit * 3, 60)),
  });

  const response = await fetch('https://music.163.com/api/search/get/web', {
    method: 'POST',
    headers: {
      ...neteaseHeaders,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = await response.json();
  return data?.result?.songs || [];
}

async function validateNeteaseCookie(cookie) {
  const account = await getNeteaseAccount(cookie);
  return account.valid;
}

async function getNeteaseAccount(cookie) {
  const normalizedCookie = normalizeNeteaseCookie(cookie);
  if (!normalizedCookie) return { valid: false, userId: null, nickname: '' };

  const response = await fetch('https://music.163.com/api/nuser/account/get', {
    headers: createNeteaseHeaders(normalizedCookie),
  });
  const data = await response.json();
  const userId = data?.profile?.userId || data?.account?.id || null;
  return {
    valid: Boolean(userId),
    userId,
    nickname: data?.profile?.nickname || '',
  };
}


async function filterPlayableSongs(rawSongs, resultLimit, cookie) {
  const playableSongs = [];
  const batchSize = 8;

  for (let i = 0; i < rawSongs.length && playableSongs.length < resultLimit; i += batchSize) {
    const batch = rawSongs.slice(i, i + batchSize);
    const results = await Promise.all(batch.map(async (song) => ({
      song,
      playableUrl: await getNeteasePlayableUrl(String(song.id), cookie),
    })));

    for (const result of results) {
      if (result.playableUrl) playableSongs.push(result.song);
      if (playableSongs.length >= resultLimit) break;
    }
  }

  return playableSongs;
}

async function getDailyRecommendSongs(cookie, resultLimit) {
  const normalizedCookie = normalizeNeteaseCookie(cookie);
  if (!normalizedCookie) return { valid: false, songs: [] };
  const validCookie = await validateNeteaseCookie(normalizedCookie);
  if (!validCookie) return { valid: false, songs: [] };

  const response = await fetch('https://music.163.com/api/v3/discovery/recommend/songs', {
    headers: createNeteaseHeaders(normalizedCookie),
  });
  const data = await response.json();
  const rawSongs = (data?.data?.dailySongs || data?.recommend || []).map(mapNeteaseSong);
  const songs = await filterPlayableSongs(rawSongs, resultLimit, normalizedCookie);
  return { valid: Boolean(data?.data?.dailySongs || data?.recommend), songs };
}

async function getUserPlaylists(cookie) {
  const account = await getNeteaseAccount(cookie);
  if (!account.valid || !account.userId) return { valid: false, playlists: [] };

  const response = await fetch(`https://music.163.com/api/user/playlist?uid=${encodeURIComponent(account.userId)}&limit=100&offset=0`, {
    headers: createNeteaseHeaders(cookie),
  });
  const data = await response.json();
  const playlists = (data?.playlist || []).map((playlist) => ({
    id: playlist.id,
    name: playlist.name,
    trackCount: playlist.trackCount || 0,
  }));

  return { valid: true, playlists };
}

async function getPlaylistPlayableSongs(playlistId, cookie, resultLimit) {
  const response = await fetch(`https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(playlistId)}&n=${resultLimit * 2}`, {
    headers: createNeteaseHeaders(cookie),
  });
  const data = await response.json();
  const tracks = data?.playlist?.tracks || [];
  const songs = await filterPlayableSongs(tracks.map(mapNeteaseSong), resultLimit, cookie);
  return songs;
}

const app = express();
app.use(express.json({ limit: '10mb' }));

// 请求日志中间件
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    if (req.path.startsWith('/api/')) {
      console.log(`${req.method} ${req.path} ${res.statusCode} ${ms}ms`);
    }
  });
  next();
});

// 统一异步错误处理包装器
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch((e) => {
      console.error(`[${req.method} ${req.path}]`, e.message);
      res.status(500).json({ error: '服务器内部错误' });
    });
  };
}

// 输入验证工具
function validate(obj, rules) {
  for (const [field, checks] of Object.entries(rules)) {
    const val = obj[field];
    for (const check of checks) {
      if (check.required && (val === undefined || val === null || String(val).trim() === '')) {
        return check.message || `${field} 为必填项`;
      }
      if (check.minLength && typeof val === 'string' && val.trim().length < check.minLength) {
        return check.message || `${field} 至少需要 ${check.minLength} 个字符`;
      }
      if (check.maxLength && typeof val === 'string' && val.length > check.maxLength) {
        return check.message || `${field} 不能超过 ${check.maxLength} 个字符`;
      }
      if (check.pattern && typeof val === 'string' && !check.pattern.test(val)) {
        return check.message || `${field} 格式不正确`;
      }
    }
  }
  return null;
}

function createDefaultPlaylists() {
  return [
    { id: 'favorites', name: 'Favorites', songs: [] },
    { id: 'visual-set', name: 'Visual Set', songs: [] },
  ];
}

function normalizePlaylists(value) {
  if (!Array.isArray(value) || value.length === 0) return createDefaultPlaylists();
  return value.map((playlist) => ({
    id: String(playlist.id || `playlist-${Date.now()}`),
    name: String(playlist.name || 'Playlist'),
    songs: Array.isArray(playlist.songs) ? playlist.songs : [],
  }));
}

async function readPlaylistsFile() {
  try {
    const raw = await fs.readFile(playlistsPath, 'utf8');
    return normalizePlaylists(JSON.parse(raw));
  } catch (error) {
    return createDefaultPlaylists();
  }
}

async function writePlaylistsFile(playlists) {
  await fs.mkdir(dataDir, { recursive: true });
  const normalized = normalizePlaylists(playlists);
  await fs.writeFile(playlistsPath, JSON.stringify(normalized, null, 2), 'utf8');
  return normalized;
}

app.get('/api/playlists', asyncHandler(async (_req, res) => {
  res.json({ playlists: await readPlaylistsFile() });
}));

app.put('/api/playlists', asyncHandler(async (req, res) => {
  const playlists = await writePlaylistsFile(req.body?.playlists);
  res.json({ playlists });
}));

app.get('/api/netease/cookie', asyncHandler(async (_req, res) => {
  const account = await getNeteaseAccount(browserNeteaseCookie);
  res.json({
    hasCookie: Boolean(browserNeteaseCookie),
    valid: account.valid,
    userId: account.userId,
    nickname: account.nickname,
  });
}));

app.put('/api/netease/cookie', asyncHandler(async (req, res) => {
  browserNeteaseCookie = normalizeNeteaseCookie(req.body?.cookie);
  playableUrlCache.clear();
  searchCache.clear();
  const account = await getNeteaseAccount(browserNeteaseCookie);
  res.json({ hasCookie: Boolean(browserNeteaseCookie), valid: account.valid, userId: account.userId, nickname: account.nickname });
}));

app.get('/api/netease/search', asyncHandler(async (req, res) => {
    const keywords = String(req.query.keywords || '').trim();
    const requestedLimit = Number(req.query.limit || '30');
    const cookie = readNeteaseCookie(req);
    const hasCookie = Boolean(normalizeNeteaseCookie(cookie));
    const resultLimit = hasCookie
      ? (Number.isFinite(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 40)) : 30)
      : (Number.isFinite(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 20)) : 12);
    const includeDebug = String(req.query.debug || '') === '1';

    if (!keywords) {
      res.status(400).json({ error: 'Missing keywords' });
      return;
    }

    const searchMode = hasCookie ? `cookie::${normalizeNeteaseCookie(cookie)}` : 'anonymous-baseline';
    const cacheKey = `${keywords.toLowerCase()}::${resultLimit}::${searchMode}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ ...cached.payload, cached: true });
      return;
    }

    const searchResult = hasCookie
      ? await fetchNeteaseSearchSongs(keywords, resultLimit, cookie)
      : { songs: await fetchAnonymousNeteaseSearchSongs(keywords, resultLimit), debug: { mode: 'anonymous-github' } };
    const rawSongs = searchResult.songs.map(mapNeteaseSong);
    const songs = await filterPlayableSongs(rawSongs, resultLimit, cookie);
    const payload = { songs, rawCount: rawSongs.length, filteredCount: songs.length };
    if (rawSongs.length > 0 || songs.length > 0) {
      searchCache.set(cacheKey, { payload, expiresAt: Date.now() + searchCacheTtl });
    }

    res.json(includeDebug ? { ...payload, debug: searchResult.debug } : payload);
}));

app.get('/api/netease/liked', asyncHandler(async (req, res) => {
  const requestedLimit = Number(req.query.limit || '50');
  const resultLimit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 80)) : 50;
  const cookie = readNeteaseCookie(req);
  const userPlaylists = await getUserPlaylists(cookie);

  if (!userPlaylists.valid || userPlaylists.playlists.length === 0) {
    res.status(401).json({ error: 'Netease cookie is invalid or expired', songs: [] });
    return;
  }

  const likedPlaylist = userPlaylists.playlists[0];
  const songs = await getPlaylistPlayableSongs(String(likedPlaylist.id), cookie, resultLimit);
  res.json({ songs, playlist: likedPlaylist });
}));

app.get('/api/netease/playlists', asyncHandler(async (req, res) => {
  const cookie = readNeteaseCookie(req);
  const userPlaylists = await getUserPlaylists(cookie);

  if (!userPlaylists.valid) {
    res.status(401).json({ error: 'Netease cookie is invalid or expired', playlists: [] });
    return;
  }

  res.json({ playlists: userPlaylists.playlists.slice(1) });
}));

app.get('/api/netease/playlist', asyncHandler(async (req, res) => {
  const id = String(req.query.id || '');
  const requestedLimit = Number(req.query.limit || '50');
  const resultLimit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 80)) : 50;
  const cookie = readNeteaseCookie(req);

  if (!id) {
    res.status(400).json({ error: 'Missing id' });
    return;
  }

  const account = await getNeteaseAccount(cookie);
  if (!account.valid) {
    res.status(401).json({ error: 'Netease cookie is invalid or expired', songs: [] });
    return;
  }

  const songs = await getPlaylistPlayableSongs(id, cookie, resultLimit);
  res.json({ songs });
}));

app.get('/api/netease/daily-recommend', asyncHandler(async (req, res) => {
  const requestedLimit = Number(req.query.limit || '30');
  const resultLimit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 50)) : 30;
  const cookie = readNeteaseCookie(req);
  const result = await getDailyRecommendSongs(cookie, resultLimit);

  if (!result.valid) {
    res.status(401).json({ error: 'Netease cookie is invalid or expired', songs: [] });
    return;
  }

  res.json({ songs: result.songs });
}));

app.get('/api/netease/lyric', asyncHandler(async (req, res) => {
  const id = String(req.query.id || '');
  const cookie = readNeteaseCookie(req);
  if (!id) {
    res.status(400).json({ error: 'Missing id' });
    return;
  }

  const response = await fetch(`https://music.163.com/api/song/lyric?id=${encodeURIComponent(id)}&lv=-1&kv=-1&tv=-1`, {
    headers: createNeteaseHeaders(cookie),
  });
  const data = await response.json();
  res.json({
    lyric: data?.lrc?.lyric || '',
    translatedLyric: data?.tlyric?.lyric || '',
  });
}));

app.get('/api/netease/url', asyncHandler(async (req, res) => {
  const id = String(req.query.id || '');
  const cookie = readNeteaseCookie(req);
  if (!id) {
    res.status(400).json({ error: 'Missing id' });
    return;
  }

  res.json({ url: await getNeteasePlayableUrl(id, cookie) });
}));

app.get('/api/netease/audio', asyncHandler(async (req, res) => {
  const id = String(req.query.id || '');
  const cookie = readNeteaseCookie(req);
  if (!id) {
    res.status(400).json({ error: 'Missing id' });
    return;
  }

  const playableUrl = await getNeteasePlayableUrl(id, cookie);
  if (!playableUrl) {
    res.status(404).json({ error: 'No playable url for this song' });
    return;
  }

  const headers = createNeteaseHeaders(cookie);
  if (req.headers.range) headers.Range = req.headers.range;

  const audioResponse = await fetch(playableUrl, { headers });
  res.status(audioResponse.status);
  ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach((header) => {
    const value = audioResponse.headers.get(header);
    if (value) res.setHeader(header, value);
  });

  if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'audio/mpeg');
  if (audioResponse.body) {
    const reader = audioResponse.body.getReader();
    const pump = async () => {
      const { done, value } = await reader.read();
      if (done) {
        res.end();
        return;
      }
      res.write(Buffer.from(value), pump);
    };
    pump();
  } else {
    res.end();
  }
}));

// ===== SoulScape Auth API =====
import crypto from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const USERS_FILE = path.join(__dirname, 'data', 'users.json');
function readUsers() {
  try { if (existsSync(USERS_FILE)) return JSON.parse(readFileSync(USERS_FILE, 'utf-8')); } catch {}
  return {};
}
function writeUsers(users) {
  const dir = path.dirname(USERS_FILE);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

const AUTH_RULES = {
  username: [
    { required: true, message: '请输入用户名' },
    { minLength: 2, message: '用户名至少 2 个字符' },
    { maxLength: 20, message: '用户名不能超过 20 个字符' },
    { pattern: /^[a-zA-Z0-9_一-龥]+$/, message: '用户名只能包含中英文、数字和下划线' },
  ],
  password: [
    { required: true, message: '请输入密码' },
    { minLength: 6, message: '密码至少 6 个字符' },
    { maxLength: 64, message: '密码不能超过 64 个字符' },
  ],
  nickname: [
    { required: true, message: '请输入昵称' },
    { maxLength: 16, message: '昵称不能超过 16 个字符' },
  ],
};

app.post('/api/auth/register', asyncHandler(async (req, res) => {
  const { username, password, nickname } = req.body;
  const err = validate(req.body, AUTH_RULES);
  if (err) return res.status(400).json({ error: err });
  const users = readUsers();
  if (users[username]) return res.status(400).json({ error: '用户名已存在' });
  const hash = crypto.createHash('sha256').update(password).digest('hex');
  const token = crypto.randomBytes(32).toString('hex');
  users[username] = { username, password: hash, nickname, token };
  writeUsers(users);
  res.json({ token, user: { username, nickname } });
}));

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  const { username, password } = req.body;
  const err = validate(req.body, {
    username: AUTH_RULES.username,
    password: AUTH_RULES.password,
  });
  if (err) return res.status(400).json({ error: err });
  const users = readUsers();
  const user = users[username];
  if (!user) return res.status(400).json({ error: '用户名或密码错误' });
  const hash = crypto.createHash('sha256').update(password).digest('hex');
  if (hash !== user.password) return res.status(400).json({ error: '用户名或密码错误' });
  const token = crypto.randomBytes(32).toString('hex');
  user.token = token;
  writeUsers(users);
  res.json({ token, user: { username: user.username, nickname: user.nickname } });
}));

app.get('/api/auth/me', asyncHandler(async (req, res) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: '未登录' });
  const users = readUsers();
  const user = Object.values(users).find(u => u.token === token);
  if (!user) return res.status(401).json({ error: '登录已过期' });
  res.json({ user: { username: user.username, nickname: user.nickname } });
}));

// ===== SoulScape Chat API =====
const LLM_API_KEY = process.env.LLM_API_KEY || '';
const LLM_BASE_URL = process.env.LLM_BASE_URL || 'https://api.deepseek.com';
const LLM_MODEL = process.env.LLM_MODEL || 'deepseek-chat';

function buildSystemPrompt(style, emotion, posture) {
  const base = `你叫灵境，是一个AI情绪陪伴者。\n\n# 用户当前状态\n- 面部表情：${emotion}\n- 肢体姿态：${posture}\n\n# 回复要求\n2-3句话，口语化，像朋友聊天。注意用户表情和姿态透露的真实情绪。`;
  const styles = {
    '温柔陪伴': base + '\n你的语调温和、有共情力。先说"我理解你的感受"，再回应。不评判不说教。',
    '理性分析': base + '\n你的语调冷静清晰。先总结问题核心，再给2-3个看待角度。',
    '犀利点醒': base + '\n你的语调干脆直接。勇敢点破用户在逃避的东西，犀利但出于关心。',
    '幽默调侃': base + '\n你的语调轻松有趣。用幽默化解沉重，不拿用户痛苦开玩笑。'
  };
  return styles[style] || styles['温柔陪伴'];
}

app.post('/api/chat/send', asyncHandler(async (req, res) => {
  const { text, emotion, posture, aiStyle, history } = req.body;
  if (!text || String(text).trim().length === 0) return res.status(400).json({ error: '请输入内容' });
  if (String(text).length > 500) return res.status(400).json({ error: '消息不能超过 500 个字符' });

  const systemPrompt = buildSystemPrompt(aiStyle || '温柔陪伴', emotion || '中性', posture || '正常');
  const messages = [
    { role: 'system', content: systemPrompt },
    ...(history || []).slice(-20).map(h => ({ role: h.role, content: h.content })),
    { role: 'user', content: String(text).trim() }
  ];

  const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LLM_API_KEY}` },
    body: JSON.stringify({ model: LLM_MODEL, messages, temperature: 0.8, max_tokens: 300 })
  });

  const data = await response.json();
  const reply = data.choices?.[0]?.message?.content || '我在听...';
  res.json({ reply });
}));

app.post('/api/chat/generate-diary', asyncHandler(async (req, res) => {
  const { messages } = req.body;
  if (!messages || !Array.isArray(messages)) return res.status(400).json({ error: '缺少对话内容' });
  const prompt = `将这段对话写成一篇50-100字的温暖日记，返回JSON: {"title":"...","content":"..."}\n\n对话：\n${messages.map(m => (m.role === 'user' ? '用户' : 'AI') + '：' + m.content).join('\n')}`;

  const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LLM_API_KEY}` },
    body: JSON.stringify({ model: LLM_MODEL, messages: [{ role: 'user', content: prompt }], temperature: 0.7, max_tokens: 300, response_format: { type: 'json_object' } })
  });

  const data = await response.json();
  try { res.json({ diary: JSON.parse(data.choices?.[0]?.message?.content || '{}') }); }
  catch { res.json({ diary: { title: '今日对话', content: '今天你聊了一些心里话。' } }); }
}));

app.post('/api/image/analyze', asyncHandler(async (req, res) => {
  const { imageBase64 } = req.body;
  if (!imageBase64) return res.status(400).json({ error: '缺少图片数据' });
  const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LLM_API_KEY}` },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [{ role: 'user', content: [{ type: 'text', text: '描述这张照片的内容和情绪，温暖中文，60字以内。' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } }] }],
      max_tokens: 200
    })
  });
  const data = await response.json();
  res.json({ analysis: data.choices?.[0]?.message?.content || '值得珍藏的瞬间。' });
}));

app.post('/api/life-analysis', asyncHandler(async (req, res) => {
  const { familyBg, experiences } = req.body;
  if (!familyBg && !experiences) return res.status(400).json({ error: '请至少填写一项' });
  const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LLM_API_KEY}` },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [{ role: 'system', content: '你是资深心理咨询师。请用温暖专业的中文分析用户成长背景对TA的影响，并给建设性建议。800字以内。' }, { role: 'user', content: `原生家庭：${familyBg || '未提供'}\n\n关键经历：${experiences || '未提供'}\n\n请分析。` }],
      temperature: 0.6, max_tokens: 1500
    })
  });
  const data = await response.json();
  res.json({ report: data.choices?.[0]?.message?.content || '分析生成中...' });
}));

app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(port, '127.0.0.1', () => {
  console.log(`SoulScape is running at http://127.0.0.1:${port}`);
});


