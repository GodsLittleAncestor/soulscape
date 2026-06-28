import React, { useState, useEffect } from 'react';
import { X, Send, Loader2, RefreshCw } from 'lucide-react';

interface Props {
  onClose: () => void;
  onAnalyzed: (report: string) => void;
}

const STORAGE_KEY = 'soulscape_life_analysis';

function loadSaved(): { familyBg: string; experiences: string; report: string } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { familyBg: '', experiences: '', report: '' };
}

function saveData(data: { familyBg: string; experiences: string; report: string }) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {}
}

export function LifeAnalysis({ onClose, onAnalyzed }: Props) {
  const saved = loadSaved();
  const [familyBg, setFamilyBg] = useState(saved.familyBg);
  const [experiences, setExperiences] = useState(saved.experiences);
  const [report, setReport] = useState(saved.report);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<'input' | 'result'>(saved.report ? 'result' : 'input');

  // Auto-save form data
  useEffect(() => {
    saveData({ familyBg, experiences, report });
  }, [familyBg, experiences, report]);

  async function analyze() {
    if (!familyBg.trim() || !experiences.trim()) return;
    setLoading(true);
    try {
      const res = await fetch('/api/life-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ familyBg: familyBg.trim(), experiences: experiences.trim() })
      });
      const data = await res.json();
      const text = data.report || '分析生成中...';
      setReport(text);
      saveData({ familyBg: familyBg.trim(), experiences: experiences.trim(), report: text });
      setStep('result');
      onAnalyzed(text);
    } catch {
      setReport('分析失败，请稍后再试');
    }
    setLoading(false);
  }

  function reset() {
    setFamilyBg('');
    setExperiences('');
    setReport('');
    setStep('input');
    saveData({ familyBg: '', experiences: '', report: '' });
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-6"
      style={{ background: 'rgba(2,4,10,0.85)', backdropFilter: 'blur(4px)' }}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl flex flex-col"
        style={{ background: 'rgba(8,12,24,0.95)', border: '1px solid rgba(255,255,255,0.06)', scrollbarWidth: 'thin' }}>

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.04]">
          <span className="text-sm text-white/60 tracking-wide">🧠 个人历程分析</span>
          <button onClick={onClose} className="p-1.5 text-white/25 hover:text-white/60 transition-colors rounded-lg hover:bg-white/5">
            <X size={18} />
          </button>
        </div>

        {step === 'input' ? (
          <>
            <div className="px-6 py-5 space-y-5">
              <p className="text-xs text-white/35 leading-relaxed">
                填写你的原生家庭背景和成长关键经历，AI 将从心理学角度分析这些经历对你的影响，并给出自我成长建议。内容保存在本地浏览器中。
              </p>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.15em] text-white/40 mb-2">原生家庭背景</label>
                <textarea
                  value={familyBg}
                  onChange={e => setFamilyBg(e.target.value)}
                  placeholder="描述你的家庭环境、父母关系、成长氛围..."
                  rows={4}
                  className="w-full resize-none bg-white/[0.03] border border-white/[0.06] rounded-xl px-4 py-3 text-sm text-white/70 placeholder-white/15 outline-none focus:border-white/20 transition-colors"
                  style={{ scrollbarWidth: 'thin' }}
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.15em] text-white/40 mb-2">关键成长经历</label>
                <textarea
                  value={experiences}
                  onChange={e => setExperiences(e.target.value)}
                  placeholder="记录对你影响深刻的经历——美好的、困难的、改变你的事..."
                  rows={4}
                  className="w-full resize-none bg-white/[0.03] border border-white/[0.06] rounded-xl px-4 py-3 text-sm text-white/70 placeholder-white/15 outline-none focus:border-white/20 transition-colors"
                  style={{ scrollbarWidth: 'thin' }}
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/[0.04] flex gap-3">
              {saved.report && (
                <button onClick={() => { setReport(saved.report); setStep('result'); }}
                  className="flex-1 py-2.5 rounded-xl text-sm text-white/40 hover:text-white/70 transition-colors border border-white/[0.06] flex items-center justify-center gap-2">
                  <RefreshCw size={14} />
                  查看上次分析
                </button>
              )}
              <button
                onClick={analyze}
                disabled={loading || !familyBg.trim() || !experiences.trim()}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium tracking-wide transition-all disabled:opacity-20"
                style={{ background: 'rgba(139,92,246,0.25)', color: '#c4b5fd', border: '1px solid rgba(139,92,246,0.2)' }}>
                {loading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                {loading ? 'AI 分析中...' : '开始分析'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="px-6 py-5 flex-1">
              <div className="text-sm text-white/70 leading-relaxed whitespace-pre-wrap">{report}</div>
            </div>
            <div className="px-6 py-4 border-t border-white/[0.04] flex gap-3">
              <button onClick={reset}
                className="flex-1 py-2.5 rounded-xl text-sm text-white/40 hover:text-white/70 transition-colors border border-white/[0.06] flex items-center justify-center gap-2">
                <RefreshCw size={14} />
                重新填写
              </button>
              <button onClick={onClose}
                className="flex-1 py-2.5 rounded-xl text-sm font-medium tracking-wide transition-all"
                style={{ background: 'rgba(99,102,241,0.2)', color: '#a5b4fc', border: '1px solid rgba(99,102,241,0.25)' }}>
                完成
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
