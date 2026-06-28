import React, { useState, useEffect, useCallback } from 'react';
import { X, LogIn, UserPlus, LogOut, CheckCircle, AlertCircle } from 'lucide-react';

interface Props {
  onClose: () => void;
  onUserChange?: (user: UserInfo | null) => void;
}

export interface UserInfo {
  username: string;
  nickname: string;
  token: string;
}

const AUTH_KEY = 'soulscape_user';

export function getStoredUser(): UserInfo | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function isLoggedIn(): boolean {
  return !!getStoredUser();
}

export function getUserName(): string {
  return getStoredUser()?.nickname || getStoredUser()?.username || '';
}

export function getUserPrompt(): string | null {
  const user = getStoredUser();
  if (!user) return null;
  return localStorage.getItem(`soulscape_prompt_${user.username}`) || null;
}

function PromptEditor({ username }: { username: string }) {
  const STORAGE_KEY = `soulscape_prompt_${username}`;
  const [prompt, setPrompt] = useState(() => localStorage.getItem(STORAGE_KEY) || '');
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);

  function save() {
    if (prompt.trim()) {
      localStorage.setItem(STORAGE_KEY, prompt.trim());
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  if (!open) return (
    <button onClick={() => setOpen(true)}
      className="w-full text-xs text-white/30 hover:text-white/60 py-2 rounded-xl transition-colors border border-white/[0.04]">
      ⚙ 自定义 Prompt
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-white/40 uppercase tracking-wider">自定义 Prompt</span>
        <button onClick={() => setOpen(false)} className="text-white/20 hover:text-white/50 text-xs">收起</button>
      </div>
      <textarea
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        placeholder="告诉 AI 你的偏好，例如：&#10;我喜欢简短直接的回答，不要啰嗦..."
        rows={3}
        className="w-full resize-none rounded-xl px-3 py-2 text-xs text-white/60 placeholder-white/15 bg-white/[0.03] border border-white/[0.06] outline-none focus:border-white/20"
        style={{ scrollbarWidth: 'thin' }}
      />
      <button onClick={save}
        className={`w-full py-2 rounded-xl text-xs transition-all ${saved ? 'text-green-400 bg-green-500/10 border border-green-500/20' : 'text-white/50 border border-white/[0.06] hover:bg-white/[0.02]'}`}>
        {saved ? '✓ 已保存' : '保存'}
      </button>
      <p className="text-[10px] text-white/15">这个提示词会追加到 AI 的系统 Prompt 中，让 AI 更懂你。</p>
    </div>
  );
}

export function AuthPanel({ onClose, onUserChange }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [user, setUser] = useState<UserInfo | null>(() => getStoredUser());
  const [validating, setValidating] = useState(true);

  // Auto-validate on mount
  useEffect(() => {
    const stored = getStoredUser();
    if (!stored) { setValidating(false); return; }
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${stored.token}` }
    }).then(r => r.json()).then(d => {
      if (d.error) {
        localStorage.removeItem(AUTH_KEY);
        setUser(null);
        onUserChange?.(null);
      } else {
        setUser({ ...d.user, token: stored.token });
        onUserChange?.({ ...d.user, token: stored.token });
      }
    }).catch(() => {}).finally(() => setValidating(false));
  }, []);

  const handleLogin = useCallback(async () => {
    setError('');
    if (!username || !password) { setError('请填写用户名和密码'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const u: UserInfo = { username: data.user.username, nickname: data.user.nickname, token: data.token };
      localStorage.setItem(AUTH_KEY, JSON.stringify(u));
      setUser(u);
      onUserChange?.(u);
      setUsername(''); setPassword('');
    } catch (e: any) {
      setError(e.message || '登录失败');
    }
    setLoading(false);
  }, [username, password]);

  const handleRegister = useCallback(async () => {
    setError('');
    if (!username || !password || !nickname) { setError('请填写完整信息'); return; }
    if (password.length < 6) { setError('密码至少6位'); return; }
    if (username.length < 3) { setError('用户名至少3位'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, nickname })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const u: UserInfo = { username: data.user.username, nickname: data.user.nickname, token: data.token };
      localStorage.setItem(AUTH_KEY, JSON.stringify(u));
      setUser(u);
      onUserChange?.(u);
      setUsername(''); setPassword(''); setNickname('');
    } catch (e: any) {
      setError(e.message || '注册失败');
    }
    setLoading(false);
  }, [username, password, nickname]);

  function handleLogout() {
    localStorage.removeItem(AUTH_KEY);
    setUser(null);
    onUserChange?.(null);
  }

  if (validating) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6"
      style={{ background: 'rgba(2,4,10,0.75)', backdropFilter: 'blur(4px)' }}>
      <div className="w-full max-w-sm rounded-2xl overflow-hidden" style={{
        background: 'rgba(8,12,24,0.95)', border: '1px solid rgba(255,255,255,0.06)'
      }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-white/[0.04]">
          <span className="text-sm text-white/60 tracking-wide">
            {user ? '👤 账号' : (mode === 'login' ? '登录' : '创建账号')}
          </span>
          <button onClick={onClose} className="p-1.5 text-white/25 hover:text-white/60 rounded-lg hover:bg-white/5 transition-colors">
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-6">
          {user ? (
            /* Logged in state */
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full flex items-center justify-center text-xl"
                  style={{ background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.2)' }}>🧑</div>
                <div>
                  <p className="text-sm text-white/80 font-medium">{user.nickname}</p>
                  <p className="text-xs text-white/30 flex items-center gap-1">
                    @{user.username}
                    <CheckCircle size={12} className="text-green-400/60" />
                  </p>
                </div>
              </div>

              {/* Custom Prompt */}
              <PromptEditor username={user.username} />

              <div className="grid grid-cols-2 gap-2 text-center text-xs">
                <div className="rounded-xl py-3" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.04)' }}>
                  <p className="text-white/50 font-medium">{localStorage.getItem('soulscape_chat_messages') ? JSON.parse(localStorage.getItem('soulscape_chat_messages')!).length : 0}</p>
                  <p className="text-white/20 mt-0.5">消息</p>
                </div>
                <div className="rounded-xl py-3" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.04)' }}>
                  <p className="text-white/50 font-medium">{localStorage.getItem('soulscape_diaries') ? JSON.parse(localStorage.getItem('soulscape_diaries')!).length : 0}</p>
                  <p className="text-white/20 mt-0.5">日记</p>
                </div>
              </div>

              <button onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm transition-colors"
                style={{ color: 'rgba(248,113,113,0.7)', border: '1px solid rgba(248,113,113,0.15)', background: 'rgba(248,113,113,0.05)' }}>
                <LogOut size={15} /> 退出登录
              </button>
            </div>
          ) : (
            /* Login/Register form */
            <div className="space-y-4">
              {/* Tab switcher */}
              <div className="flex rounded-lg overflow-hidden border border-white/[0.06]">
                <button onClick={() => { setMode('login'); setError(''); }}
                  className={`flex-1 py-2.5 text-xs tracking-wide transition-colors flex items-center justify-center gap-1.5 ${
                    mode === 'login' ? 'bg-white/[0.06] text-white/80' : 'text-white/25 hover:text-white/50'}`}>
                  <LogIn size={13} /> 登录
                </button>
                <button onClick={() => { setMode('register'); setError(''); }}
                  className={`flex-1 py-2.5 text-xs tracking-wide transition-colors flex items-center justify-center gap-1.5 ${
                    mode === 'register' ? 'bg-white/[0.06] text-white/80' : 'text-white/25 hover:text-white/50'}`}>
                  <UserPlus size={13} /> 注册
                </button>
              </div>

              {/* Form fields */}
              {mode === 'register' && (
                <input value={nickname} onChange={e => setNickname(e.target.value)}
                  placeholder="昵称" autoComplete="name"
                  className="w-full px-4 py-2.5 rounded-xl text-sm text-white/70 placeholder-white/15 bg-white/[0.03] border border-white/[0.06] outline-none focus:border-white/20 transition-colors" />
              )}
              <input value={username} onChange={e => setUsername(e.target.value)}
                placeholder="用户名" autoComplete="username"
                className="w-full px-4 py-2.5 rounded-xl text-sm text-white/70 placeholder-white/15 bg-white/[0.03] border border-white/[0.06] outline-none focus:border-white/20 transition-colors" />
              <input value={password} onChange={e => setPassword(e.target.value)}
                type="password" placeholder="密码（至少6位）" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                className="w-full px-4 py-2.5 rounded-xl text-sm text-white/70 placeholder-white/15 bg-white/[0.03] border border-white/[0.06] outline-none focus:border-white/20 transition-colors"
                onKeyDown={e => { if (e.key === 'Enter') mode === 'login' ? handleLogin() : handleRegister(); }} />

              {/* Error */}
              {error && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs"
                  style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.15)' }}>
                  <AlertCircle size={13} className="text-red-400 flex-shrink-0" />
                  <span className="text-red-400/80">{error}</span>
                </div>
              )}

              {/* Submit */}
              <button
                onClick={mode === 'login' ? handleLogin : handleRegister}
                disabled={loading}
                className="w-full py-2.5 rounded-xl text-sm font-medium tracking-wide transition-all disabled:opacity-40 flex items-center justify-center gap-2"
                style={{ background: 'rgba(99,102,241,0.2)', color: '#c7d2fe', border: '1px solid rgba(99,102,241,0.25)' }}>
                {loading ? (
                  <span className="inline-block w-4 h-4 border-2 border-white/20 border-t-white/60 rounded-full animate-spin" />
                ) : mode === 'login' ? (
                  <><LogIn size={14} /> 登录</>
                ) : (
                  <><UserPlus size={14} /> 注册</>
                )}
              </button>

              <p className="text-center text-[11px] text-white/15">
                {mode === 'login' ? '还没有账号？' : '已有账号？'}
                <button onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}
                  className="ml-1 text-indigo-400/60 hover:text-indigo-400 transition-colors">
                  {mode === 'login' ? '立即注册' : '去登录'}
                </button>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
