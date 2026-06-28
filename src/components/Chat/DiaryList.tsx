import React, { useState, useEffect } from 'react';
import { X, Trash2 } from 'lucide-react';

const DIARY_KEY = 'soulscape_diaries';
const CHAT_KEY = 'soulscape_chat_messages';

interface Diary {
  title: string;
  content: string;
  date: string;
  emotion: string;
}

interface Props {
  onClose: () => void;
}

export function DiaryList({ onClose }: Props) {
  const [diaries, setDiaries] = useState<Diary[]>([]);
  const [chatCount, setChatCount] = useState(0);
  const [selectedDiary, setSelectedDiary] = useState<Diary | null>(null);

  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(DIARY_KEY) || '[]');
      setDiaries(d);
      const c = JSON.parse(localStorage.getItem(CHAT_KEY) || '[]');
      setChatCount(c.length);
    } catch {}
  }, []);

  function deleteDiary(index: number) {
    const next = diaries.filter((_, i) => i !== index);
    setDiaries(next);
    localStorage.setItem(DIARY_KEY, JSON.stringify(next));
    if (selectedDiary === diaries[index]) setSelectedDiary(null);
  }

  function clearChat() {
    localStorage.setItem(CHAT_KEY, '[]');
    setChatCount(0);
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6"
      style={{ background: 'rgba(2,4,10,0.85)', backdropFilter: 'blur(4px)' }}>
      <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl flex flex-col"
        style={{ background: 'rgba(8,12,24,0.95)', border: '1px solid rgba(255,255,255,0.06)', scrollbarWidth: 'thin' }}>

        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.04]">
          <span className="text-sm text-white/60 tracking-wide">📊 记录 · 日记</span>
          <button onClick={onClose} className="p-1.5 text-white/25 hover:text-white/60 rounded-lg hover:bg-white/5 transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Stats bar */}
        <div className="flex items-center gap-6 px-6 py-3 border-b border-white/[0.04] text-xs">
          <span className="text-white/30">{chatCount} 条聊天记录</span>
          <span className="text-white/30">{diaries.length} 篇日记</span>
          {chatCount > 0 && (
            <button onClick={clearChat} className="text-red-400/50 hover:text-red-400 transition-colors ml-auto">
              清空聊天
            </button>
          )}
        </div>

        {/* Diary list */}
        <div className="flex-1 overflow-y-auto" style={{ scrollbarWidth: 'thin' }}>
          {diaries.length === 0 && chatCount === 0 ? (
            <p className="text-white/20 text-center py-16 text-sm">还没有记录。和灵境聊一会儿，再生成日记吧。</p>
          ) : diaries.length === 0 ? (
            <p className="text-white/20 text-center py-16 text-sm">在聊天框点 📖 生成第一篇情绪日记</p>
          ) : selectedDiary ? (
            <div className="px-6 py-5">
              <button onClick={() => setSelectedDiary(null)}
                className="text-xs text-white/30 hover:text-white/60 mb-4 transition-colors">← 返回列表</button>
              <div className="text-xs text-white/30 mb-2">
                {new Date(selectedDiary.date).toLocaleString('zh-CN')} · {selectedDiary.emotion}
              </div>
              <h3 className="text-base font-medium text-white/80 mb-3">{selectedDiary.title}</h3>
              <p className="text-sm text-white/60 leading-relaxed whitespace-pre-wrap">{selectedDiary.content}</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.03]">
              {diaries.map((d, i) => (
                <div key={i} className="px-6 py-4 cursor-pointer hover:bg-white/[0.02] transition-colors group flex items-start justify-between"
                  onClick={() => setSelectedDiary(d)}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-medium text-white/60 truncate">{d.title}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full"
                        style={{
                          background: d.emotion === '开心' ? 'rgba(251,191,36,0.15)' :
                            d.emotion === '难过' ? 'rgba(167,139,250,0.15)' :
                            d.emotion === '愤怒' ? 'rgba(248,113,113,0.15)' :
                            'rgba(255,255,255,0.08)',
                          color: d.emotion === '开心' ? '#fbbf24' :
                            d.emotion === '难过' ? '#a78bfa' :
                            d.emotion === '愤怒' ? '#f87171' : 'rgba(255,255,255,0.4)'
                        }}>
                        {d.emotion}
                      </span>
                    </div>
                    <p className="text-xs text-white/30 line-clamp-2">{d.content}</p>
                  </div>
                  <div className="flex items-center gap-2 ml-4">
                    <span className="text-[10px] text-white/20 whitespace-nowrap">
                      {new Date(d.date).toLocaleDateString('zh-CN')}
                    </span>
                    <button onClick={(e) => { e.stopPropagation(); deleteDiary(i); }}
                      className="opacity-0 group-hover:opacity-100 p-1 text-white/20 hover:text-red-400 transition-all">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
