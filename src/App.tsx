import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { UI } from './components/UI/UI';
import { MapScene } from './components/AudioVisualizer/MapScene';
import { ChatPanel } from './components/Chat/ChatPanel';
import { LifeAnalysis } from './components/Chat/LifeAnalysis';
import { DiaryList } from './components/Chat/DiaryList';
import { AuthPanel, getStoredUser, type UserInfo } from './components/Chat/AuthPanel';
import { useEffect, useState, useCallback, useMemo } from 'react';
import { readGroundEqSettingsStorage, writeGroundEqSettingsStorage, type StoredGroundEqSettings } from './lib/groundEqSettings';
import {
  BUILT_IN_THEME_IDS,
  CUSTOM_THEME_ID,
  createCustomThemeColors,
  readActiveCustomThemeStorage,
  readActiveThemeStorage,
  readCustomThemeStorage,
  readThemeRotationStorage,
  themes,
  writeActiveCustomThemeStorage,
  writeActiveThemeStorage,
  writeCustomThemeStorage,
  writeThemeRotationStorage,
  type CustomThemeSettings,
  type ThemeRotationSettings,
} from './lib/themes';

function readInitialCustomThemeState() {
  const presets = readCustomThemeStorage();
  return {
    presets,
    activeId: readActiveCustomThemeStorage(presets),
  };
}

export default function App() {
  const [theme, setTheme] = useState(readActiveThemeStorage);
  const [showChat, setShowChat] = useState(false);
  const [showDiary, setShowDiary] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [showLifeAnalysis, setShowLifeAnalysis] = useState(false);
  const [authUser, setAuthUser] = useState<UserInfo | null>(getStoredUser);
  const [lifeContext, setLifeContext] = useState<string | null>(null);
  const [emotion, setEmotion] = useState('中性');
  const [posture, setPosture] = useState('正常');
  const [aiStyle, setAiStyle] = useState('温柔陪伴');

  const handleLifeAnalyzed = (report: string) => {
    setLifeContext(report);
    setShowLifeAnalysis(false);
    setShowChat(true);
  };

  const onEmotionChange = useCallback((em: string, po: string) => {
    setEmotion(em);
    setPosture(po);
  }, []);
  const [groundEqSettings, setGroundEqSettings] = useState<StoredGroundEqSettings>(readGroundEqSettingsStorage);
  const [customThemeState, setCustomThemeState] = useState(readInitialCustomThemeState);
  const customThemes = customThemeState.presets;
  const activeCustomThemeId = customThemeState.activeId;
  const activeCustomTheme = customThemes.find((preset) => preset.id === activeCustomThemeId) || customThemes[0];
  const availableRotationThemeIds = [...BUILT_IN_THEME_IDS, ...customThemes.map((preset) => preset.id)];
  const [themeRotation, setThemeRotation] = useState<ThemeRotationSettings>(() => readThemeRotationStorage(availableRotationThemeIds));
  const resolvedTheme = theme === CUSTOM_THEME_ID ? createCustomThemeColors(activeCustomTheme) : (themes[theme] || themes['nocturnal']);
  const sceneRotationSpeed = activeCustomTheme?.rotationSpeed ?? resolvedTheme.uRotationSpeed;
  const showPlayerPanel = activeCustomTheme?.showPlayerPanel ?? resolvedTheme.uShowPlayerPanel;

  // Emotion-driven theme tinting
  const emotionTheme = useMemo(() => {
    const t = { ...resolvedTheme,
      uBaseColor1: resolvedTheme.uBaseColor1.clone(),
      uBaseColor2: resolvedTheme.uBaseColor2.clone(),
      uCoolCore: resolvedTheme.uCoolCore.clone(),
      uCoolEdge: resolvedTheme.uCoolEdge.clone(),
      uWarmCore: resolvedTheme.uWarmCore.clone(),
      uWarmEdge: resolvedTheme.uWarmEdge.clone(),
      uRippleColor: resolvedTheme.uRippleColor.clone(),
    };

    const emotionTints: Record<string, { warm: THREE.Color; cool: THREE.Color; glow: number }> = {
      '开心': { warm: new THREE.Color('#f59e0b'), cool: new THREE.Color('#fbbf24'), glow: 1.3 },
      '难过': { warm: new THREE.Color('#6366f1'), cool: new THREE.Color('#a78bfa'), glow: 0.6 },
      '愤怒': { warm: new THREE.Color('#ef4444'), cool: new THREE.Color('#f87171'), glow: 1.4 },
      '惊讶': { warm: new THREE.Color('#f97316'), cool: new THREE.Color('#22d3ee'), glow: 1.5 },
      '恐惧': { warm: new THREE.Color('#6b7280'), cool: new THREE.Color('#9ca3af'), glow: 0.4 },
      '中性': { warm: new THREE.Color('#818cf8'), cool: new THREE.Color('#6366f1'), glow: 1.0 },
    };

    const tint = emotionTints[emotion] || emotionTints['中性'];

    // Blend 40% emotion tint into warm/cool
    t.uWarmCore.lerp(tint.warm, 0.4);
    t.uWarmEdge.lerp(tint.warm, 0.3);
    t.uCoolCore.lerp(tint.cool, 0.35);
    t.uCoolEdge.lerp(tint.cool, 0.25);
    t.uRippleColor.lerp(tint.warm, 0.5);
    t.uGlowIntensity *= tint.glow;
    // Tint base colors slightly
    t.uBaseColor1.lerp(tint.cool, 0.15);
    t.uBaseColor2.lerp(tint.cool, 0.1);

    return t;
  }, [resolvedTheme, emotion]);

  const updateTheme = (themeId: string) => {
    setTheme(themeId);
    writeActiveThemeStorage(themeId);
  };

  const activateThemeId = (themeId: string) => {
    if (BUILT_IN_THEME_IDS.includes(themeId)) {
      updateTheme(themeId);
      return;
    }

    if (customThemes.some((preset) => preset.id === themeId)) {
      updateCustomThemes(customThemes, themeId);
      updateTheme(CUSTOM_THEME_ID);
    }
  };

  const updateCustomThemes = (settings: CustomThemeSettings[], activeId = activeCustomThemeId) => {
    setCustomThemeState({ presets: settings, activeId });
    writeCustomThemeStorage(settings);
    writeActiveCustomThemeStorage(activeId);
  };

  const updateThemeRotation = (settings: ThemeRotationSettings) => {
    setThemeRotation(settings);
    writeThemeRotationStorage(settings, availableRotationThemeIds);
  };

  const updateGroundEqSettings = (settings: StoredGroundEqSettings) => {
    setGroundEqSettings(settings);
    writeGroundEqSettingsStorage(settings);
  };

  useEffect(() => {
    const normalized = readThemeRotationStorage(availableRotationThemeIds);
    setThemeRotation((current) => {
      const nextThemeIds = current.themeIds.filter((id) => availableRotationThemeIds.includes(id));
      const next = { ...current, themeIds: nextThemeIds.length ? nextThemeIds : normalized.themeIds };
      writeThemeRotationStorage(next, availableRotationThemeIds);
      return next;
    });
  }, [customThemes.length]);

  useEffect(() => {
    if (!themeRotation.enabled || themeRotation.themeIds.length < 2) return;

    const timer = window.setInterval(() => {
      const currentThemeId = theme === CUSTOM_THEME_ID ? activeCustomThemeId : theme;
      const currentIndex = themeRotation.themeIds.indexOf(currentThemeId);
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % themeRotation.themeIds.length : 0;
      activateThemeId(themeRotation.themeIds[nextIndex]);
    }, themeRotation.intervalSeconds * 1000);

    return () => window.clearInterval(timer);
  }, [themeRotation, theme, activeCustomThemeId, customThemes]);

  // Convert THREE.Color to css strings
  const bgDark = `#${resolvedTheme.uBaseColor1.getHexString()}`;

  return (
    <div className="relative w-screen h-screen overflow-hidden text-[#94a3b8] font-sans selection:bg-blue-500/30 transition-colors duration-1000" style={{ backgroundColor: bgDark }}>
      <UI
        theme={theme}
        resolvedTheme={resolvedTheme}
        customThemes={customThemes}
        activeCustomThemeId={activeCustomThemeId}
        themeRotation={themeRotation}
        groundEqSettings={groundEqSettings}
        showPlayerPanel={showPlayerPanel}
        showChat={showChat}
        setShowChat={setShowChat}
        emotion={emotion}
        posture={posture}
        aiStyle={aiStyle}
        setAiStyle={setAiStyle}
        setShowLifeAnalysis={setShowLifeAnalysis}
        setShowDiary={setShowDiary}
        setShowAuth={setShowAuth}
        authUser={authUser}
        onThemeChange={updateTheme}
        onCustomThemesChange={updateCustomThemes}
        onThemeRotationChange={updateThemeRotation}
        onGroundEqSettingsChange={updateGroundEqSettings}
      />
      <div className="absolute inset-0 z-0">
        <Canvas camera={{ position: [35, 25, 35], fov: 45 }}>
          <MapScene themeColors={emotionTheme} groundEqSettings={groundEqSettings} rotationSpeed={sceneRotationSpeed} />
        </Canvas>
      </div>

      {/* Chat Panel: centered, 2/3 width, full height, solid dark bg */}
      {showChat && (
        <div className="absolute inset-0 z-30 flex items-stretch justify-center pointer-events-none">
          <div className="pointer-events-auto animate-fade-in" style={{ width: '66.666%' }}>
            <ChatPanel currentEmotion={emotion} currentPosture={posture} aiStyle={aiStyle} lifeContext={lifeContext} onClose={() => { setShowChat(false); setLifeContext(null); }} onEmotionChange={(e, p) => { setEmotion(e); setPosture(p); }} />
          </div>
        </div>
      )}

      {/* Life Analysis modal */}
      {showAuth && <AuthPanel onClose={() => setShowAuth(false)} onUserChange={setAuthUser} />}
      {showDiary && <DiaryList onClose={() => setShowDiary(false)} />}
      {showLifeAnalysis && <LifeAnalysis onClose={() => setShowLifeAnalysis(false)} onAnalyzed={handleLifeAnalyzed} />}

    </div>
  );
}
