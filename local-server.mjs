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
app.use(express.json({ limit: '1mb' }));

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

app.get('/api/playlists', async (_req, res) => {
  res.json({ playlists: await readPlaylistsFile() });
});

app.put('/api/playlists', async (req, res) => {
  try {
    const playlists = await writePlaylistsFile(req.body?.playlists);
    res.json({ playlists });
  } catch (error) {
    res.status(500).json({ error: 'Unable to save playlists' });
  }
});

app.get('/api/netease/cookie', async (_req, res) => {
  try {
    const account = await getNeteaseAccount(browserNeteaseCookie);
    res.json({
      hasCookie: Boolean(browserNeteaseCookie),
      valid: account.valid,
      userId: account.userId,
      nickname: account.nickname,
    });
  } catch (error) {
    res.status(500).json({ error: 'Unable to check Netease cookie' });
  }
});

app.put('/api/netease/cookie', async (req, res) => {
  try {
    browserNeteaseCookie = normalizeNeteaseCookie(req.body?.cookie);
    playableUrlCache.clear();
    searchCache.clear();
    const account = await getNeteaseAccount(browserNeteaseCookie);
    res.json({ hasCookie: Boolean(browserNeteaseCookie), valid: account.valid, userId: account.userId, nickname: account.nickname });
  } catch (error) {
    res.status(500).json({ error: 'Unable to save Netease cookie' });
  }
});

app.get('/api/netease/search', async (req, res) => {
  try {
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
  } catch (error) {
    res.status(500).json({ error: 'Netease search failed' });
  }
});

app.get('/api/netease/liked', async (req, res) => {
  try {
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
  } catch (error) {
    res.status(500).json({ error: 'Netease liked songs failed' });
  }
});

app.get('/api/netease/playlists', async (req, res) => {
  try {
    const cookie = readNeteaseCookie(req);
    const userPlaylists = await getUserPlaylists(cookie);

    if (!userPlaylists.valid) {
      res.status(401).json({ error: 'Netease cookie is invalid or expired', playlists: [] });
      return;
    }

    res.json({ playlists: userPlaylists.playlists.slice(1) });
  } catch (error) {
    res.status(500).json({ error: 'Netease playlists failed' });
  }
});

app.get('/api/netease/playlist', async (req, res) => {
  try {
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
  } catch (error) {
    res.status(500).json({ error: 'Netease playlist failed' });
  }
});

app.get('/api/netease/daily-recommend', async (req, res) => {
  try {
    const requestedLimit = Number(req.query.limit || '30');
    const resultLimit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 50)) : 30;
    const cookie = readNeteaseCookie(req);
    const result = await getDailyRecommendSongs(cookie, resultLimit);

    if (!result.valid) {
      res.status(401).json({ error: 'Netease cookie is invalid or expired', songs: [] });
      return;
    }

    res.json({ songs: result.songs });
  } catch (error) {
    res.status(500).json({ error: 'Netease daily recommend failed' });
  }
});

app.get('/api/netease/lyric', async (req, res) => {
  try {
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
  } catch (error) {
    res.status(500).json({ error: 'Netease lyric failed' });
  }
});

app.get('/api/netease/url', async (req, res) => {
  try {
    const id = String(req.query.id || '');
    const cookie = readNeteaseCookie(req);
    if (!id) {
      res.status(400).json({ error: 'Missing id' });
      return;
    }

    res.json({ url: await getNeteasePlayableUrl(id, cookie) });
  } catch (error) {
    res.status(500).json({ error: 'Netease url failed' });
  }
});

app.get('/api/netease/audio', async (req, res) => {
  try {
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
  } catch (error) {
    res.status(500).json({ error: 'Netease audio proxy failed' });
  }
});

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

app.use(express.json({ limit: '10mb' }));

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password, nickname } = req.body;
    if (!username || !password || !nickname) return res.status(400).json({ error: '请填写完整' });
    const users = readUsers();
    if (users[username]) return res.status(400).json({ error: '用户名已存在' });
    const hash = crypto.createHash('sha256').update(password).digest('hex');
    const token = crypto.randomBytes(32).toString('hex');
    users[username] = { username, password: hash, nickname, token };
    writeUsers(users);
    res.json({ token, user: { username, nickname } });
  } catch (e) { res.status(500).json({ error: '注册失败' }); }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const users = readUsers();
    const user = users[username];
    if (!user) return res.status(400).json({ error: '用户名或密码错误' });
    const hash = crypto.createHash('sha256').update(password).digest('hex');
    if (hash !== user.password) return res.status(400).json({ error: '用户名或密码错误' });
    const token = crypto.randomBytes(32).toString('hex');
    user.token = token;
    writeUsers(users);
    res.json({ token, user: { username: user.username, nickname: user.nickname } });
  } catch (e) { res.status(500).json({ error: '登录失败' }); }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    if (!token) return res.status(401).json({ error: '未登录' });
    const users = readUsers();
    const user = Object.values(users).find(u => u.token === token);
    if (!user) return res.status(401).json({ error: '登录已过期' });
    res.json({ user: { username: user.username, nickname: user.nickname } });
  } catch (e) { res.status(500).json({ error: '获取失败' }); }
});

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

app.post('/api/chat/send', async (req, res) => {
  try {
    const { text, emotion, posture, aiStyle, history } = req.body;
    if (!text) return res.status(400).json({ error: '请输入内容' });

    const systemPrompt = buildSystemPrompt(aiStyle || '温柔陪伴', emotion || '中性', posture || '正常');
    const messages = [
      { role: 'system', content: systemPrompt },
      ...(history || []).map(h => ({ role: h.role, content: h.content })),
      { role: 'user', content: text }
    ];

    const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LLM_API_KEY}` },
      body: JSON.stringify({ model: LLM_MODEL, messages, temperature: 0.8, max_tokens: 300 })
    });

    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content || '我在听...';
    res.json({ reply });
  } catch (e) {
    console.error('Chat error:', e.message);
    res.status(500).json({ error: 'AI 回复失败' });
  }
});

app.post('/api/chat/generate-diary', async (req, res) => {
  try {
    const { messages } = req.body;
    const prompt = `将这段对话写成一篇50-100字的温暖日记，返回JSON: {"title":"...","content":"..."}\n\n对话：\n${messages.map(m => (m.role === 'user' ? '用户' : 'AI') + '：' + m.content).join('\n')}`;

    const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LLM_API_KEY}` },
      body: JSON.stringify({ model: LLM_MODEL, messages: [{ role: 'user', content: prompt }], temperature: 0.7, max_tokens: 300, response_format: { type: 'json_object' } })
    });

    const data = await response.json();
    try { res.json({ diary: JSON.parse(data.choices?.[0]?.message?.content || '{}') }); }
    catch { res.json({ diary: { title: '今日对话', content: '今天你聊了一些心里话。' } }); }
  } catch (e) {
    res.status(500).json({ error: '生成失败' });
  }
});

app.post('/api/image/analyze', async (req, res) => {
  try {
    const { imageBase64 } = req.body;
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
  } catch (e) {
    res.status(500).json({ error: '分析失败' });
  }
});

app.post('/api/life-analysis', async (req, res) => {
  try {
    const { familyBg, experiences } = req.body;
    const response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${LLM_API_KEY}` },
      body: JSON.stringify({
        model: LLM_MODEL,
        messages: [{ role: 'system', content: '你是资深心理咨询师。请用温暖专业的中文分析用户成长背景对TA的影响，并给建设性建议。800字以内。' }, { role: 'user', content: `原生家庭：${familyBg}\n\n关键经历：${experiences}\n\n请分析。` }],
        temperature: 0.6, max_tokens: 1500
      })
    });
    const data = await response.json();
    res.json({ report: data.choices?.[0]?.message?.content || '分析生成中...' });
  } catch (e) {
    res.status(500).json({ error: '分析失败' });
  }
});

app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(port, '127.0.0.1', () => {
  console.log(`SoulScape is running at http://127.0.0.1:${port}`);
});


