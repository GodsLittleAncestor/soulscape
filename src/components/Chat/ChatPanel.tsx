import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Send, Mic, MicOff, X, Volume2, VolumeX, BookOpen, Loader2, Trash2 } from 'lucide-react';
import { getUserPrompt } from './AuthPanel';
import * as faceapi from '@vladmandic/face-api';

const EXPRESSION_MAP: Record<string, string> = {
  happy: '开心', neutral: '中性', sad: '难过', angry: '愤怒',
  fearful: '恐惧', surprised: '惊讶', disgusted: '愤怒'
};

interface Message {
  role: string; content: string; emotion?: string; aiStyle?: string;
}

interface Props {
  currentEmotion: string;
  currentPosture: string;
  aiStyle: string;
  lifeContext?: string | null;
  onClose: () => void;
  onEmotionChange?: (emotion: string, posture: string) => void;
}

const STORAGE_KEY = 'soulscape_chat_messages';
const DIARY_KEY = 'soulscape_diaries';

function loadMessages(): Message[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveMessages(msgs: Message[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(msgs.slice(-100))); } catch {}
}

export function ChatPanel({ currentEmotion, currentPosture, aiStyle, lifeContext, onClose, onEmotionChange }: Props) {
  const detectVideoRef = useRef<HTMLVideoElement>(null);
  const [camOn, setCamOn] = useState(true);
  const [camStream, setCamStream] = useState<MediaStream | null>(null);
  const timerRef = useRef<number>(0);
  const lastFacePos = useRef({ cx: 0.5, cy: 0.5, ratio: 0.5 });

  // Camera stream - get once, share to all video elements
  useEffect(() => {
    if (!camOn) return;
    navigator.mediaDevices.getUserMedia({ video: { width: 160, height: 160 }, audio: false })
      .then(s => {
        setCamStream(s);
      })
      .catch(() => setCamOn(false));
    return () => { camStream?.getTracks().forEach(t => t.stop()); };
  }, [camOn]);

  // Attach stream to video when both are ready
  useEffect(() => {
    if (camStream && detectVideoRef.current) {
      detectVideoRef.current.srcObject = camStream;
    }
  }, [camStream]);

  // Face detection
  useEffect(() => {
    if (!camOn || !camStream) return;
    let cancelled = false;
    async function load() {
      try {
        await faceapi.nets.tinyFaceDetector.loadFromUri('/models');
        await faceapi.nets.faceExpressionNet.loadFromUri('/models');
      } catch {}
    }
    load();

    const detect = async () => {
      if (cancelled) return;
      const v = detectVideoRef.current;
      if (!v || v.readyState < 2) { timerRef.current = window.setTimeout(detect, 500); return; }
      try {
        const d = await faceapi.detectSingleFace(v, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.35 })).withFaceExpressions();
        if (d) {
          const top = Object.entries(d.expressions).sort((a, b) => b[1] - a[1])[0];
          const emotion = EXPRESSION_MAP[top[0]] || '中性';
          const box = d.detection.box;
          const faceCy = box.y + box.height / 2;
          const faceCx = box.x + box.width / 2;
          const vh = v.videoHeight;
          const vw = v.videoWidth;
          const faceRatio = box.height / vh;
          const prev = lastFacePos.current;

          // Posture from movement compared to last position
          const dy = (faceCy / vh) - prev.cy;
          const dx = (faceCx / vw) - prev.cx;
          const dr = faceRatio - prev.ratio;

          let posture = '正常';
          if (Math.abs(dy) > 0.06) posture = dy > 0 ? '低头' : '抬头';
          else if (Math.abs(dx) > 0.06) posture = dx > 0 ? '右移' : '左移';
          else if (dr > 0.08) posture = '靠近';
          else if (dr < -0.08) posture = '远离';

          // Update stored position (cx=horizontal, cy=vertical)
          lastFacePos.current = { cx: faceCx / vw, cy: faceCy / vh, ratio: faceRatio };

          onEmotionChange?.(emotion, posture);
        }
      } catch {}
      timerRef.current = window.setTimeout(detect, 400);
    };
    detect();
    return () => { cancelled = true; clearTimeout(timerRef.current); };
  }, [camOn, camStream]);
  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = loadMessages();
    if (lifeContext && !saved.find(m => m.content === lifeContext)) {
      return [{ role: 'assistant', content: lifeContext, aiStyle }, ...saved];
    }
    return saved.length > 0 ? saved : [];
  });

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [diarying, setDiarying] = useState(false);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Persist on change
  useEffect(() => { saveMessages(messages); }, [messages]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // Inject lifeContext
  useEffect(() => {
    if (lifeContext && !messages.find(m => m.content === lifeContext)) {
      setMessages(prev => [{ role: 'assistant', content: lifeContext, aiStyle }, ...prev]);
    }
  }, [lifeContext]);

  async function send(text: string) {
    if (!text.trim()) return;
    const userMsg: Message = { role: 'user', content: text.trim(), emotion: currentEmotion };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    try {
      const history = messages.map(m => ({ role: m.role, content: m.content }));
      const res = await fetch('/api/chat/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.trim(), emotion: currentEmotion, posture: currentPosture, aiStyle, history, lifeContext: lifeContext || undefined, customPrompt: getUserPrompt() || undefined })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setMessages(prev => [...prev, { role: 'assistant', content: data.reply, aiStyle }]);
      if (!muted) speakText(data.reply);
    } catch (e: any) {
      const msg = e.message || '';
      let errText = '抱歉，AI 回复失败';
      if (msg.includes('401') || msg.includes('Authentication') || msg.includes('api key')) {
        errText = 'AI 服务认证失败：请检查 API Key 配置是否正确。点击侧边栏 → 设置，确认 .env 中的 LLM_API_KEY';
      } else if (msg.includes('429') || msg.includes('rate') || msg.includes('quota')) {
        errText = 'API 调用频率过高或配额用尽，请稍后再试';
      } else if (msg.includes('timeout') || msg.includes('network') || msg.includes('fetch')) {
        errText = '网络连接失败，请检查网络后重试';
      } else if (msg.includes('500') || msg.includes('server')) {
        errText = 'AI 服务暂时不可用，请稍后再试';
      } else if (msg) {
        errText = `AI 回复失败：${msg}`;
      }
      setMessages(prev => [...prev, { role: 'assistant', content: errText }]);
    }
    setLoading(false);
  }

  // Generate emotion diary
  async function generateDiary() {
    if (messages.length < 2) return;
    setDiarying(true);
    try {
      const res = await fetch('/api/chat/generate-diary', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: messages.map(m => ({ role: m.role, content: m.content })) })
      });
      const data = await res.json();
      const diary = data.diary || { title: '今日对话', content: '一段值得记录的时光。' };

      // Save diary to localStorage
      const diaries = JSON.parse(localStorage.getItem(DIARY_KEY) || '[]');
      diaries.unshift({ ...diary, date: new Date().toISOString(), emotion: currentEmotion });
      localStorage.setItem(DIARY_KEY, JSON.stringify(diaries.slice(0, 30)));

      // Show diary as system message in chat
      setMessages(prev => [...prev, {
        role: 'assistant', content: `📊 **${diary.title}**\n\n${diary.content}`,
        aiStyle: '情绪日记'
      }]);
    } catch {
      setMessages(prev => [...prev, { role: 'assistant', content: '日记生成失败，请稍后再试' }]);
    }
    setDiarying(false);
  }

  function startVoice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { send('你好'); return; }
    const rec = new SR(); rec.lang = 'zh-CN'; rec.interimResults = false;
    setListening(true); rec.start();
    rec.onresult = (e: any) => { send(e.results[0][0].transcript); setListening(false); };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
  }

  const audioRef = useRef<HTMLAudioElement>(null);

  const STYLE_RATE: Record<string, number> = {
    '温柔陪伴': 0.85, '理性分析': 0.95, '犀利点醒': 1.10, '幽默调侃': 1.20,
  };

  const voicesReady = useRef(false);

  // Pre-load voices - they load async in Chrome
  useEffect(() => {
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) voicesReady.current = true;
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = () => { voicesReady.current = true; };
  }, []);

  const [voiceWarning, setVoiceWarning] = useState(false);

  function pickBestVoice(): SpeechSynthesisVoice | null {
    const voices = window.speechSynthesis.getVoices();
    const priority = ['Xiaoxiao', 'Yunxi', 'Xiaoyi', 'Yunyang', 'Yunjian', 'Xiaochen'];
    for (const p of priority) {
      const v = voices.find(v => v.name.includes(p) && v.lang.startsWith('zh'));
      if (v) return v;
    }
    return voices.find(v => v.lang.startsWith('zh')) || null;
  }

  function hasGoodVoice(): boolean {
    const voices = window.speechSynthesis.getVoices();
    return voices.some(v => v.name.includes('Xiaoxiao') || v.name.includes('Yunxi') ||
      v.name.includes('Xiaoyi') || v.name.includes('Yunyang'));
  }

  function speakText(text: string) {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = STYLE_RATE[aiStyle] || 1.0;
    u.pitch = 1.0;
    u.volume = 1;
    const voice = pickBestVoice();
    if (voice) u.voice = voice;

    // Warn once if no good voice
    if (!hasGoodVoice()) setVoiceWarning(true);

    window.speechSynthesis.speak(u);
  }

  function clearHistory() {
    setMessages([]);
    saveMessages([]);
  }

  return (
    <div className="h-full flex flex-col rounded-2xl overflow-hidden" style={{ background: 'rgba(2,4,10,0.85)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <style>{`
        .chat-scroll::-webkit-scrollbar { width: 4px; }
        .chat-scroll::-webkit-scrollbar-track { background: transparent; }
        .chat-scroll::-webkit-scrollbar-thumb { background: transparent; border-radius: 2px; }
        .chat-scroll:hover::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.06); }
        .chat-scroll::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.12); }
      `}</style>
      {/* Header - taller for camera */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-white/[0.04]">
        {/* Left: camera toggle + camera feed */}
        <div className="flex items-center gap-2">
          <button onClick={() => setCamOn(!camOn)}
            className={`p-1.5 rounded-lg transition-colors text-xs ${camOn ? 'text-green-400' : 'text-white/25 hover:text-white/50'}`}
            title={camOn ? '关闭摄像头' : '开启摄像头'}>
            {camOn ? '📹' : '📷'}
          </button>
          {camOn && camStream ? (
            <video ref={detectVideoRef} autoPlay playsInline muted
              className="rounded-lg object-cover"
              style={{ width: 56, height: 42, border: '1px solid rgba(255,255,255,0.08)' }} />
          ) : (
            <div className="rounded-lg flex items-center justify-center text-white/20 text-[10px]"
              style={{ width: 56, height: 42, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.04)' }}>
              {camOn ? '...' : 'OFF'}
            </div>
          )}
        </div>

        {/* Center: style name */}
        <span className="text-[11px] text-white/30 tracking-wide flex-1 text-center">{aiStyle}</span>

        {/* Right: emotion + posture stack */}
        <div className="flex flex-col items-end gap-0.5 mr-1">
          <span className="text-[11px] font-medium leading-none"
            style={{ color: currentEmotion === '开心' ? '#fbbf24' : currentEmotion === '难过' ? '#a78bfa' : currentEmotion === '愤怒' ? '#f87171' : currentEmotion === '惊讶' ? '#fb923c' : currentEmotion === '恐惧' ? '#9ca3af' : '#94a3b8' }}>
            {currentEmotion}
          </span>
          <span className="text-[10px] text-white/25 leading-none">{currentPosture}</span>
        </div>

        {/* Buttons */}
        <div className="flex items-center gap-0.5">
          <button onClick={generateDiary} disabled={diarying || messages.length < 2}
            className="p-1.5 rounded-lg transition-colors text-white/25 hover:text-amber-400 disabled:opacity-15"
            title="生成情绪日记">
            {diarying ? <Loader2 size={15} className="animate-spin" /> : <BookOpen size={15} />}
          </button>
          <button onClick={() => { if (confirm('确定清除所有聊天记录？')) clearHistory(); }}
            className="p-1.5 rounded-lg transition-colors text-white/20 hover:text-red-400"
            title="清除聊天记录">
            <Trash2 size={15} />
          </button>
          <button onClick={() => setMuted(!muted)}
            className={`p-1.5 rounded-lg transition-colors ${muted ? 'text-red-400/60 hover:text-red-400' : 'text-white/25 hover:text-white/50'}`}
            title={muted ? '开启声音' : '关闭声音'}>
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button onClick={onClose} className="p-1.5 text-white/20 hover:text-white/60 transition-colors"><X size={15} /></button>
        </div>
      </div>

      {/* Voice warning banner */}
      {voiceWarning && (
        <div className="mx-4 mt-1 px-3 py-2 rounded-lg flex items-center justify-between text-[11px]"
          style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.15)' }}>
          <span className="text-amber-400/80">未检测到高质量中文语音包，AI 回复声音可能不佳</span>
          <button onClick={() => setVoiceWarning(false)}
            className="text-amber-400/50 hover:text-amber-400 ml-2 flex-shrink-0">✕</button>
        </div>
      )}

      {/* Messages with WeChat-style avatars */}
      <div className="chat-scroll flex-1 overflow-y-auto px-5 py-4 space-y-4 text-sm"
        style={{ scrollbarWidth: 'thin', scrollbarColor: 'transparent transparent' }}
        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.scrollbarColor = 'rgba(255,255,255,0.08) transparent'; }}
        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.scrollbarColor = 'transparent transparent'; }}
      >
        {messages.length === 0 && (
          <p className="text-white/15 text-center py-20">和灵境聊聊吧，我在听...</p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex items-end gap-2 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
            {/* Avatar */}
            {m.role === 'user' ? (
              <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-sm"
                style={{ background: 'rgba(99,102,241,0.15)', border: '1px solid rgba(99,102,241,0.2)' }}>🧑</div>
            ) : (
              <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-base"
                style={{ background: 'rgba(139,92,246,0.15)', border: '1px solid rgba(139,92,246,0.2)' }}>🌌</div>
            )}
            {/* Bubble */}
            <div className={`${m.role === 'user' ? 'items-end' : 'items-start'} flex flex-col`} style={{ maxWidth: '70%' }}>
              <div style={{
                padding: '10px 16px', borderRadius: '16px', fontSize: '14px', lineHeight: 1.6,
                background: m.aiStyle === '情绪日记'
                  ? 'rgba(251,191,36,0.08)'
                  : m.role === 'user' ? 'rgba(99,102,241,0.12)' : 'rgba(255,255,255,0.03)',
                border: m.aiStyle === '情绪日记'
                  ? '1px solid rgba(251,191,36,0.2)'
                  : m.role === 'user' ? '1px solid rgba(99,102,241,0.15)' : '1px solid rgba(255,255,255,0.04)',
                color: m.aiStyle === '情绪日记' ? '#fcd34d' : m.role === 'user' ? '#c7d2fe' : 'rgba(255,255,255,0.7)',
                borderBottomRightRadius: m.role === 'user' ? '6px' : '16px',
                borderBottomLeftRadius: m.aiStyle === '情绪日记' || m.role === 'assistant' ? '6px' : '16px',
                whiteSpace: 'pre-wrap' as const,
              }}>
                {m.content}
              </div>
            </div>
          </div>
        ))}
        {loading && <p className="text-white/15 text-xs text-center animate-pulse">灵境正在思考...</p>}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="flex items-center gap-3 px-5 py-4 border-t border-white/[0.04]">
        <button onClick={startVoice}
          className={`p-2.5 rounded-xl transition-colors ${listening ? 'bg-red-500/15 text-red-400' : 'text-white/20 hover:text-white/50'}`}>
          {listening ? <Mic size={18} /> : <MicOff size={18} />}
        </button>
        <input
          value={input} onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') send(input); }}
          placeholder="说点什么..."
          className="flex-1 bg-transparent border-none outline-none text-base text-white/70 placeholder-white/15"
        />
        <button onClick={() => send(input)} disabled={!input.trim()}
          className="p-2.5 rounded-xl text-indigo-400/70 hover:bg-white/5 disabled:opacity-15 transition-colors">
          <Send size={18} />
        </button>
      </div>
      <audio ref={audioRef} className="hidden" />
    </div>
  );
}
