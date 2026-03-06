import * as React from 'react';
import { useState, useEffect, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Float, Environment } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { motion, AnimatePresence } from 'motion/react';
import { Mic, Send, Volume2, VolumeX, Terminal, Cpu, ChevronUp, ChevronDown, Box, Circle, Triangle, Zap } from 'lucide-react';
import { Blob, type AgentMode } from './components/Blob';
import { Floor } from './components/Floor';
import { sendMessage, generateSpeech } from './services/gemini';
import Markdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import * as THREE from 'three';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const MODE_POSITIONS: Record<AgentMode, THREE.Vector3> = {
  organic: new THREE.Vector3(-8, 7, -8),
  cube: new THREE.Vector3(8, 7, -8),
  pyramid: new THREE.Vector3(-8, 7, 8),
  intact: new THREE.Vector3(8, 7, 8),
};

function CameraController({ zoomIn, targetPos }: { zoomIn: boolean, targetPos: THREE.Vector3 }) {
  useFrame((state) => {
    const targetZ = zoomIn ? 8 : 12;
    const targetY = 6; // Fixed hover height
    
    // Ideal position relative to target
    const idealPos = new THREE.Vector3(targetPos.x, targetPos.y + targetY, targetPos.z + targetZ);
    
    // Smooth lerp for "nice flow" - tuned for ~2 second transition feel
    state.camera.position.lerp(idealPos, 0.025);
    
    // Smoothly look at the target
    state.camera.lookAt(targetPos);
    state.camera.updateProjectionMatrix();
  });
  return null;
}

function SceneLights({ avatarPos }: { avatarPos: THREE.Vector3 }) {
  const target = React.useMemo(() => {
    const obj = new THREE.Object3D();
    obj.position.copy(avatarPos);
    return obj;
  }, []);

  React.useEffect(() => {
    target.position.copy(avatarPos);
  }, [avatarPos, target]);

  // 150 degrees total spread = 75 degrees half-angle
  const angle = (75 * Math.PI) / 180; 
  const radius = 25;
  const intensity = 60; // Increased for day view

  return (
    <>
      <primitive object={target} />
      
      {/* Cyan Pair */}
      <spotLight position={[avatarPos.x + radius, 11, avatarPos.z]} target={target} angle={angle} penumbra={1} intensity={intensity} color="#00ffff" />
      <spotLight position={[avatarPos.x + radius * 0.707, 18, avatarPos.z + radius * 0.707]} target={target} angle={angle} penumbra={1} intensity={intensity} color="#00ffff" />
      
      {/* Magenta Pair */}
      <spotLight position={[avatarPos.x, 11, avatarPos.z + radius]} target={target} angle={angle} penumbra={1} intensity={intensity} color="#ff00ff" />
      <spotLight position={[avatarPos.x - radius * 0.707, 18, avatarPos.z + radius * 0.707]} target={target} angle={angle} penumbra={1} intensity={intensity} color="#ff00ff" />
      
      {/* Yellow Pair */}
      <spotLight position={[avatarPos.x - radius, 11, avatarPos.z]} target={target} angle={angle} penumbra={1} intensity={intensity} color="#ffff00" />
      <spotLight position={[avatarPos.x - radius * 0.707, 18, avatarPos.z - radius * 0.707]} target={target} angle={angle} penumbra={1} intensity={intensity} color="#ffff00" />
      
      {/* Orange Pair (Replaced White) */}
      <spotLight position={[avatarPos.x, 11, avatarPos.z - radius]} target={target} angle={angle} penumbra={1} intensity={intensity} color="#ff8800" />
      <spotLight position={[avatarPos.x + radius * 0.707, 18, avatarPos.z - radius * 0.707]} target={target} angle={angle} penumbra={1} intensity={intensity * 0.75} color="#ff8800" />
    </>
  );
}

export default function App() {
  const [input, setInput] = React.useState('');
  const [messages, setMessages] = React.useState<{ role: 'user' | 'assistant', content: string }[]>([]);
  const [isSpeaking, setIsSpeaking] = React.useState(false);
  const [isListening, setIsListening] = React.useState(false);
  const [isMuted, setIsMuted] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isZoomedIn, setIsZoomedIn] = React.useState(false);
  const [mode, setMode] = React.useState<AgentMode>('organic');
  const [avatarPos, setAvatarPos] = React.useState(new THREE.Vector3(-8, 7, -8));
  const [cameraTargetPos, setCameraTargetPos] = React.useState(new THREE.Vector3(-8, 7, -8));
  const [growth, setGrowth] = React.useState(1);
  const [twist, setTwist] = React.useState(0);
  const audioContextRef = React.useRef<AudioContext | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const changeMode = (newMode: AgentMode) => {
    if (newMode === mode) return;

    // Phase 1: Shut down current avatar
    setGrowth(0);
    setTwist(1);
    
    setTimeout(() => {
      // Phase 2: Move camera to new location
      const newPos = MODE_POSITIONS[newMode];
      setCameraTargetPos(newPos);
      
      setTimeout(() => {
        // Phase 3: Emerge new avatar
        setMode(newMode);
        setAvatarPos(newPos);
        setGrowth(1);
        setTwist(0);
      }, 1000); // Camera travel time (matches lerp feel)
    }, 400); // Shut down time
  };

  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = async (text?: string) => {
    const messageText = text || input;
    if (!messageText.trim() || isLoading) return;

    const userMsg = { role: 'user' as const, content: messageText };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await sendMessage(messageText);
      const assistantMsg = { role: 'assistant' as const, content: response || "I'm sorry, I couldn't process that." };
      setMessages(prev => [...prev, assistantMsg]);

      if (!isMuted && response) {
        const base64Audio = await generateSpeech(response);
        if (base64Audio) {
          playPCM(base64Audio);
        }
      }
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  const toggleListening = () => {
    if (!('webkitSpeechRecognition' in window)) {
      alert("Speech recognition not supported in this browser.");
      return;
    }

    const SpeechRecognition = (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      handleSend(transcript);
    };

    if (isListening) {
      recognition.stop();
    } else {
      recognition.start();
    }
  };

  const playPCM = async (base64Data: string) => {
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      
      const ctx = audioContextRef.current;
      const binaryString = window.atob(base64Data);
      const len = binaryString.length;
      const bytes = new Int16Array(len / 2);
      for (let i = 0; i < len; i += 2) {
        bytes[i / 2] = binaryString.charCodeAt(i) | (binaryString.charCodeAt(i + 1) << 8);
      }

      const float32Data = new Float32Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) {
        float32Data[i] = bytes[i] / 32768;
      }

      const buffer = ctx.createBuffer(1, float32Data.length, 24000);
      buffer.getChannelData(0).set(float32Data);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      
      setIsSpeaking(true);
      source.onended = () => setIsSpeaking(false);
      source.start();
    } catch (error) {
      console.error("Error playing PCM:", error);
      setIsSpeaking(false);
    }
  };

  return (
    <div className="relative w-full h-screen bg-[#1a1a1a] overflow-hidden font-sans text-white">
      {/* 3D Background */}
      <div className="absolute inset-0 z-0">
        <Canvas camera={{ position: [0, 7, 12], fov: 45, far: 200 }}>
          <color attach="background" args={['#1a1a1a']} />
          <ambientLight intensity={1.5} color="#ffffff" />
          <hemisphereLight intensity={1.0} groundColor="#000000" />
          <pointLight position={[10, 20, 10]} intensity={1.5} color="#ffffff" />
          
          <Environment preset="city" />
          
          {/* CMYK Neon Spotlights - Octagonal Conical Funnel Effect */}
          <SceneLights avatarPos={avatarPos} />
          
          <Float speed={2} rotationIntensity={0.5} floatIntensity={0.5} position={avatarPos}>
            <Blob 
              isSpeaking={isSpeaking} 
              intensity={isLoading ? 0.4 : 0.15} 
              mode={mode}
              growth={growth}
              twist={twist}
            />
          </Float>

          <Floor avatarPosition={avatarPos} />

          <CameraController zoomIn={isZoomedIn} targetPos={cameraTargetPos} />

          <EffectComposer>
            <Bloom 
              luminanceThreshold={0.8} 
              luminanceSmoothing={0.5} 
              intensity={0.1} 
              height={300} 
            />
          </EffectComposer>

          <OrbitControls target={cameraTargetPos} enableZoom={false} enablePan={false} />
        </Canvas>
      </div>

      {/* UI Overlay */}
      <div className="absolute inset-0 z-10 flex flex-col pointer-events-none">
        {/* Header */}
        <header className="p-6 flex justify-between items-center bg-gradient-to-b from-black/80 to-transparent">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full border border-cyan-500/30 flex items-center justify-center bg-cyan-500/10 backdrop-blur-md">
              <Cpu className="w-5 h-5 text-cyan-400 animate-pulse" />
            </div>
            <div>
              <h1 className="text-lg font-medium tracking-widest uppercase text-cyan-400">Aether</h1>
              <p className="text-[10px] text-cyan-500/60 uppercase tracking-tighter">Neural Interface v2.5</p>
            </div>
          </div>
          <div className="flex gap-2 pointer-events-auto">
            {/* Mode Selectors */}
            <div className="flex bg-white/5 border border-white/10 rounded-full p-1 mr-4">
              <button 
                onClick={() => changeMode('organic')}
                className={cn(
                  "p-2 px-3 rounded-full transition-all flex items-center gap-2",
                  mode === 'organic' ? "bg-cyan-500 text-black" : "hover:bg-white/5 text-cyan-400"
                )}
                title="Organic Sphere"
              >
                <Zap className="w-4 h-4" />
                <span className="text-[10px] font-bold uppercase tracking-tighter hidden sm:inline">Organic</span>
              </button>
              <button 
                onClick={() => changeMode('cube')}
                className={cn(
                  "p-2 px-3 rounded-full transition-all flex items-center gap-2",
                  mode === 'cube' ? "bg-yellow-500 text-black" : "hover:bg-white/5 text-yellow-400"
                )}
                title="Static Cube"
              >
                <Box className="w-4 h-4" />
                <span className="text-[10px] font-bold uppercase tracking-tighter hidden sm:inline">Cube</span>
              </button>
              <button 
                onClick={() => changeMode('pyramid')}
                className={cn(
                  "p-2 px-3 rounded-full transition-all flex items-center gap-2",
                  mode === 'pyramid' ? "bg-green-500 text-black" : "hover:bg-white/5 text-green-400"
                )}
                title="Inverted Pyramid"
              >
                <Triangle className="w-4 h-4 rotate-180" />
                <span className="text-[10px] font-bold uppercase tracking-tighter hidden sm:inline">Pyramid</span>
              </button>
              <button 
                onClick={() => changeMode('intact')}
                className={cn(
                  "p-2 px-3 rounded-full transition-all flex items-center gap-2",
                  mode === 'intact' ? "bg-red-500 text-black" : "hover:bg-white/5 text-red-400"
                )}
                title="Intact Sphere"
              >
                <Circle className="w-4 h-4" />
                <span className="text-[10px] font-bold uppercase tracking-tighter hidden sm:inline">Intact</span>
              </button>
            </div>

            <button 
              onClick={() => setIsZoomedIn(!isZoomedIn)}
              className="p-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition-colors flex items-center gap-2 px-4 text-white"
            >
              {isZoomedIn ? <ChevronDown className="w-4 h-4 text-cyan-400" /> : <ChevronUp className="w-4 h-4 text-cyan-400" />}
              <span className="text-[10px] uppercase tracking-widest">{isZoomedIn ? 'Recede' : 'Approach'}</span>
            </button>
            <button 
              onClick={() => setIsMuted(!isMuted)}
              className="p-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 transition-colors"
            >
              {isMuted ? <VolumeX className="w-5 h-5 text-red-400" /> : <Volume2 className="w-5 h-5 text-cyan-400" />}
            </button>
          </div>
        </header>

        {/* Main Chat Area */}
        <main className="flex-1 overflow-hidden flex flex-col justify-end p-6 max-w-2xl mx-auto w-full">
          <div 
            ref={scrollRef}
            className="overflow-y-auto space-y-4 mb-6 pr-2 scrollbar-hide pointer-events-auto"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            <AnimatePresence initial={false}>
              {messages.map((msg, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    "flex flex-col max-w-[85%]",
                    msg.role === 'user' ? "ml-auto items-end" : "items-start"
                  )}
                >
                      <div className={cn(
                        "px-4 py-2 rounded-2xl text-sm backdrop-blur-md border",
                        msg.role === 'user' 
                          ? "bg-cyan-500/20 border-cyan-500/30 text-cyan-100 rounded-tr-none" 
                          : "bg-white/5 border-white/10 text-white rounded-tl-none"
                      )}>
                    <div className="prose prose-invert prose-sm max-w-none">
                      <Markdown>
                        {msg.content}
                      </Markdown>
                    </div>
                  </div>
                  <span className="text-[8px] uppercase tracking-widest mt-1 opacity-30">
                    {msg.role === 'user' ? 'User' : 'Aether'}
                  </span>
                </motion.div>
              ))}
              {isLoading && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex items-center gap-2 text-cyan-400/50"
                >
                  <Terminal className="w-3 h-3 animate-pulse" />
                  <span className="text-[10px] uppercase tracking-widest">Processing...</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Input Area */}
          <div className="pointer-events-auto relative">
            <div className="absolute inset-0 bg-cyan-500/5 blur-xl rounded-full" />
            <div className="relative flex items-center gap-2 p-2 bg-black/40 backdrop-blur-2xl border border-white/10 rounded-full">
              <button 
                onClick={toggleListening}
                className={cn(
                  "p-3 rounded-full transition-all duration-300",
                  isListening ? "bg-red-500/20 text-red-400 animate-pulse" : "hover:bg-white/5 text-cyan-400"
                )}
              >
                <Mic className="w-5 h-5" />
              </button>
              <input 
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Communicate with Aether..."
                className="flex-1 bg-transparent border-none outline-none text-sm placeholder:text-white/20 px-2 text-white"
              />
              <button 
                onClick={() => handleSend()}
                disabled={!input.trim() || isLoading}
                className="p-3 rounded-full bg-cyan-500 text-black hover:bg-cyan-400 disabled:opacity-50 disabled:hover:bg-cyan-500 transition-colors"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          </div>
        </main>

        {/* Footer Info */}
        <footer className="p-6 flex justify-center opacity-20">
          <div className="flex items-center gap-4 text-[10px] uppercase tracking-[0.3em]">
            <span>Void Space Active</span>
            <div className="w-1 h-1 rounded-full bg-cyan-500 animate-ping" />
            <span>Neural Link Stable</span>
          </div>
        </footer>
      </div>

      <style>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
      `}</style>
    </div>
  );
}
