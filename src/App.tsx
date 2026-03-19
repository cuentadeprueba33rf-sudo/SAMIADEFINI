import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Send, Bot, User, Sparkles, Loader2, Trash2, Plus, Mic, Menu, UserCircle, Globe, X, Info, ShieldCheck, Image as ImageIcon, FileText, Camera, Layout, Code, Eye, Maximize2, Minimize2, Download, Copy, Check, LogOut, LogIn } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { GoogleGenAI } from "@google/genai";
import { OpenRouter } from "@openrouter/sdk";
import { cn } from './lib/utils';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { 
  auth, 
  db, 
  loginWithGoogle, 
  logout, 
  onAuthStateChanged, 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  deleteDoc, 
  updateDoc, 
  Timestamp,
  handleFirestoreError,
  OperationType,
  User as FirebaseUser
} from './firebase';

// Error Boundary Component
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, error: any }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("Uncaught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      let errorMessage = "Algo salió mal.";
      try {
        const parsedError = JSON.parse(this.state.error.message);
        errorMessage = `Error de Firestore: ${parsedError.error} en ${parsedError.path}`;
      } catch (e) {
        errorMessage = this.state.error.message || errorMessage;
      }

      return (
        <div className="flex flex-col items-center justify-center h-screen bg-[#0d0d0d] text-white p-6 text-center">
          <ShieldCheck className="w-16 h-16 text-red-500 mb-4" />
          <h1 className="text-2xl font-bold mb-2">Error Crítico</h1>
          <p className="text-zinc-400 mb-6 max-w-md">{errorMessage}</p>
          <button 
            onClick={() => window.location.reload()}
            className="px-6 py-2 bg-blue-600 hover:bg-blue-700 rounded-xl transition-all"
          >
            Reiniciar Aplicación
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

interface Message {
  id: string;
  role: 'user' | 'ai';
  content: string;
  timestamp: Date;
  files?: Array<{ data: string, mimeType: string, name: string }>;
  reasoning_details?: any;
}

interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  timestamp: Date;
}

interface CanvasData {
  type: 'code' | 'markdown' | 'preview';
  title: string;
  content: string;
}

interface SelectedFile {
  data: string;
  mimeType: string;
  name: string;
  preview?: string;
}

// Initialize Gemini
const GEMINI_KEY = import.meta.env.VITE_GEMINI_API_KEY;
if (!GEMINI_KEY && typeof window !== 'undefined') {
  console.warn("VITE_GEMINI_API_KEY no encontrada en el ambiente. Configúrala en Vercel.");
}
const genAI = new GoogleGenAI({ apiKey: GEMINI_KEY || "dummy_key" });

// Initialize OpenRouter
const OPENROUTER_KEY = import.meta.env.VITE_OPENROUTER_API_KEY;
if (!OPENROUTER_KEY && typeof window !== 'undefined') {
  console.warn("VITE_OPENROUTER_API_KEY no encontrada en el ambiente. Configúrala en Vercel.");
}
const openrouter = new OpenRouter({
  apiKey: OPENROUTER_KEY || "dummy_key"
});

const MODELS = [
  { id: 'google/gemini-2.0-flash-001', name: 'SAM Flash', desc: 'Rápido y eficiente', provider: 'Google' },
  { id: 'deepseek/deepseek-r1', name: 'SAM Thinker', desc: 'Razonamiento profundo', provider: 'DeepSeek' },
  { id: 'openai/gpt-4o', name: 'SAM Pro', desc: 'Máxima inteligencia', provider: 'OpenAI' },
  { id: 'anthropic/claude-3.5-sonnet', name: 'SAM Creative', desc: 'Escritura y código', provider: 'Anthropic' },
  { id: 'nvidia/nemotron-3-super-120b-a12b:free', name: 'SAM Nemotron', desc: 'Modelo gratuito potente', provider: 'Nvidia' },
];

export default function App() {
  return (
    <ErrorBoundary>
      <SAMApp />
    </ErrorBoundary>
  );
}

function SAMApp() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState(MODELS[0].id);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [glassTransparency, setGlassTransparency] = useState(10); // 0-100
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([]);
  const [isCanvasModeActive, setIsCanvasModeActive] = useState(false);
  const [isExposureModeActive, setIsExposureModeActive] = useState(false);
  const [exposureStep, setExposureStep] = useState(0); // 0: inactive, 1: type, 2: extra, 3: tone, 4: ready
  const [exposureConfig, setExposureConfig] = useState({
    type: '',
    extra: '',
    tone: ''
  });

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsAuthReady(true);
      if (!u) {
        setSessions([]);
        setMessages([]);
        setActiveSessionId(null);
      }
    });
    return () => unsubscribe();
  }, []);

  // Load User Profile and Transparency
  useEffect(() => {
    if (!user) return;

    const userDocRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(userDocRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.glassTransparency !== undefined) {
          setGlassTransparency(data.glassTransparency);
        }
      } else {
        // Create user profile if it doesn't exist
        const userData: any = {
          uid: user.uid,
          createdAt: Timestamp.now(),
          glassTransparency: 10
        };
        if (user.email !== undefined) userData.email = user.email;
        if (user.displayName !== undefined) userData.displayName = user.displayName;
        if (user.photoURL !== undefined) userData.photoURL = user.photoURL;
        
        setDoc(userDocRef, userData).catch(err => handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`));
      }
    }, (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`));

    return () => unsubscribe();
  }, [user]);

  // Load Sessions from Firestore
  useEffect(() => {
    if (!user || !isAuthReady) return;

    const sessionsRef = collection(db, 'users', user.uid, 'sessions');
    const q = query(sessionsRef, orderBy('timestamp', 'desc'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const sessionList: ChatSession[] = snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          title: data.title,
          timestamp: data.timestamp.toDate(),
          messages: [] // Messages will be loaded separately for active session
        };
      });
      setSessions(sessionList);
      
      if (sessionList.length > 0 && !activeSessionId) {
        setActiveSessionId(sessionList[0].id);
      }
    }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/sessions`));

    return () => unsubscribe();
  }, [user, isAuthReady]);

  // Load Messages for Active Session
  useEffect(() => {
    if (!user || !activeSessionId || !isAuthReady) return;

    const messagesRef = collection(db, 'users', user.uid, 'sessions', activeSessionId, 'messages');
    const q = query(messagesRef, orderBy('timestamp', 'asc'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const messageList: Message[] = snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          role: data.role,
          content: data.content,
          timestamp: data.timestamp.toDate(),
          files: data.files,
          reasoning_details: data.reasoning_details
        };
      });
      setMessages(messageList);
    }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/sessions/${activeSessionId}/messages`));

    return () => unsubscribe();
  }, [user, activeSessionId, isAuthReady]);

  // Save transparency to Firestore
  useEffect(() => {
    if (user && isAuthReady) {
      const userDocRef = doc(db, 'users', user.uid);
      updateDoc(userDocRef, { glassTransparency }).catch(err => {
        // Ignore errors if doc doesn't exist yet (handled by profile creation effect)
      });
    }
  }, [glassTransparency, user, isAuthReady]);

  const createNewChat = async () => {
    if (!user) {
      loginWithGoogle().catch(console.error);
      return;
    }

    const sessionId = Date.now().toString();
    const sessionRef = doc(db, 'users', user.uid, 'sessions', sessionId);
    
    try {
      await setDoc(sessionRef, {
        id: sessionId,
        userId: user.uid,
        title: 'Nuevo Chat',
        timestamp: Timestamp.now()
      });
      setActiveSessionId(sessionId);
      setMessages([]);
      setIsSidebarOpen(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/sessions/${sessionId}`);
    }
  };

  const switchSession = (id: string) => {
    setActiveSessionId(id);
    setIsSidebarOpen(false);
  };

  const deleteSession = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!user) return;

    const sessionRef = doc(db, 'users', user.uid, 'sessions', id);
    try {
      await deleteDoc(sessionRef);
      if (activeSessionId === id) {
        setActiveSessionId(null);
        setMessages([]);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/sessions/${id}`);
    }
  };
  const [canvasData, setCanvasData] = useState<CanvasData | null>(null);
  const [isCanvasOpen, setIsCanvasOpen] = useState(false);
  const [isCanvasMaximized, setIsCanvasMaximized] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [canvasView, setCanvasView] = useState<'code' | 'preview'>('code');
  const [copied, setCopied] = useState(false);
  
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Sync error state with Error Modal
  useEffect(() => {
    if (error) {
      setShowErrorModal(true);
    }
  }, [error]);

  const handleCloseError = () => {
    setShowErrorModal(false);
    setError(null);
  };

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setShowAddMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const base64String = (reader.result as string).split(',')[1];
        resolve(base64String);
      };
      reader.onerror = error => reject(error);
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, type: 'image' | 'file' | 'camera') => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newFiles: SelectedFile[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const base64 = await fileToBase64(file);
        const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
        newFiles.push({
          data: base64,
          mimeType: file.type || 'application/octet-stream',
          name: file.name,
          preview
        });
      } catch (err) {
        console.error("Error processing file:", err);
      }
    }
    
    setSelectedFiles(prev => [...prev, ...newFiles]);
    setShowAddMenu(false);
    // Reset input value to allow selecting same file again
    e.target.value = '';
  };

  const removeFile = (index: number) => {
    setSelectedFiles(prev => {
      const updated = [...prev];
      if (updated[index].preview) {
        URL.revokeObjectURL(updated[index].preview!);
      }
      updated.splice(index, 1);
      return updated;
    });
  };

  const parseCanvasContent = (text: string) => {
    const canvasRegex = /\[CANVAS_START:(code|markdown|preview):(.*?)\]([\s\S]*?)\[CANVAS_END\]/;
    const match = text.match(canvasRegex);
    
    if (match) {
      const type = match[1] as 'code' | 'markdown' | 'preview';
      const title = match[2];
      const content = match[3].trim();
      const cleanText = text.replace(canvasRegex, '').trim();
      
      return {
        canvas: { type, title, content },
        cleanText
      };
    }
    
    return { canvas: null, cleanText: text };
  };

  const [streamingMessage, setStreamingMessage] = useState<Message | null>(null);
  
  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    console.log("handleSend triggered", { input: input.trim(), isLoading, user: !!user, activeSessionId });
    
    if ((!input.trim() && selectedFiles.length === 0) || isLoading || !user) {
      if (!user) {
        console.log("No user, triggering login");
        loginWithGoogle().catch(console.error);
      }
      return;
    }

    let currentSessionId = activeSessionId;

    // Create a new session if none is active
    if (!currentSessionId) {
      console.log("No active session, creating new one");
      currentSessionId = Date.now().toString();
      const sessionRef = doc(db, 'users', user.uid, 'sessions', currentSessionId);
      try {
        await setDoc(sessionRef, {
          id: currentSessionId,
          userId: user.uid,
          title: input.trim().slice(0, 30) || 'Nuevo Chat',
          timestamp: Timestamp.now()
        });
        setActiveSessionId(currentSessionId);
      } catch (err) {
        console.error("Error creating session:", err);
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/sessions/${currentSessionId}`);
        return;
      }
    }

    const messageId = Date.now().toString();
    const userMessage: Message = {
      id: messageId,
      role: 'user',
      content: input.trim(),
      timestamp: new Date(),
      files: selectedFiles.length > 0 ? selectedFiles.map(f => ({ data: f.data, mimeType: f.mimeType, name: f.name })) : undefined
    };

    // Save user message to Firestore
    const userMsgRef = doc(db, 'users', user.uid, 'sessions', currentSessionId, 'messages', messageId);
    try {
      console.log("Saving user message to Firestore");
      const firestoreData: any = {
        id: userMessage.id,
        role: userMessage.role,
        content: userMessage.content,
        timestamp: Timestamp.fromDate(userMessage.timestamp),
        sessionId: currentSessionId,
        userId: user.uid
      };
      if (userMessage.files) {
        firestoreData.files = userMessage.files;
      }
      await setDoc(userMsgRef, firestoreData);
    } catch (err) {
      console.error("Error saving user message:", err);
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/sessions/${currentSessionId}/messages/${messageId}`);
    }

    // Update session title if it's the first message (and we didn't just set it)
    if (messages.length === 0 && activeSessionId) {
      const sessionRef = doc(db, 'users', user.uid, 'sessions', currentSessionId);
      const newTitle = userMessage.content.slice(0, 30) + (userMessage.content.length > 30 ? '...' : '');
      updateDoc(sessionRef, { title: newTitle }).catch(err => 
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/sessions/${currentSessionId}`)
      );
    }

    setInput('');
    setSelectedFiles([]);
    setIsLoading(true);
    setIsStreaming(true);
    setError(null);

    try {
      console.log("Preparing AI request");
      const openRouterMessages = messages.map(m => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content,
        ...(m.reasoning_details ? { reasoning_details: m.reasoning_details } : {})
      }));

      // Add current message with images if any
      const currentContent: any[] = [{ type: 'text', text: userMessage.content }];
      userMessage.files?.forEach(f => {
        if (f.mimeType.startsWith('image/')) {
          currentContent.push({
            type: 'image_url',
            image_url: {
              url: `data:${f.mimeType};base64,${f.data}`
            }
          });
        }
      });

      openRouterMessages.push({
        role: 'user',
        content: currentContent as any
      });

      const systemInstruction = `Eres SAM (Sistema de Asistencia Multimodal), una IA avanzada diseñada por un experto en tecnología. 
      Tu personalidad es profesional, servicial y altamente capaz. 
      
      ${isExposureModeActive ? `ESTÁS EN MODO EXPOSICIÓN. El usuario ha configurado lo siguiente:
      - Tipo: ${exposureConfig.type} (investigación significa una exposición EXTREMADAMENTE LARGA, detallada, profunda y exhaustiva; consulta significa estructurada pero solo lo importante).
      - Contenido adicional: ${exposureConfig.extra}.
      - Tono: ${exposureConfig.tone} (natural es como si lo dijera el usuario, formal es con expresiones formales).
      
      Debes generar la exposición completa siguiendo estas directrices. 
      IMPORTANTE: Escribe la exposición DIRECTAMENTE en el chat normal. NO uses el formato [CANVAS_START...]. Queremos que el contenido fluya en la conversación.` : 
      isCanvasModeActive ? 'ESTÁS EN MODO CANVAS. Tu objetivo principal es generar código, markdown o previsualizaciones interactivas de alta calidad.' : 
      'Tienes una función especial llamada "Canvas" para mostrar código, markdown o previsualizaciones interactivas.'}
      
      REGLAS DE RESPUESTA:
      1. Si el usuario pide una exposición (Modo Exposición), genera un contenido EXTREMADAMENTE largo, detallado y exhaustivo. No escatimes en detalles.
      2. Usa Markdown para dar formato a tus respuestas.
      3. Si generas código o documentos largos (y NO estás en Modo Exposición), usa el formato de Canvas:
      [CANVAS_START:type:title]
      contenido aquí
      [CANVAS_END]
      
      Tipos soportados:
      - code: Para fragmentos de código con resaltado de sintaxis.
      - markdown: Para documentos estructurados.
      - preview: Para código HTML/CSS/JS que se puede ejecutar en un iframe.
      
      ${isCanvasModeActive ? 'IMPORTANTE: En Modo Canvas, NO respondas con texto conversacional. Ve DIRECTAMENTE al bloque [CANVAS_START...]. Al final, el usuario verá el resultado como un artefacto.' : 'Usa el Canvas para respuestas largas, código complejo o cuando el usuario pida "vibe coding".'}`;

      openRouterMessages.unshift({
        role: 'system',
        content: systemInstruction
      });

      console.log("Calling OpenRouter API");
      const stream: any = await openrouter.chat.send({
        chatGenerationParams: {
          model: selectedModel,
          messages: openRouterMessages as any,
          stream: true,
          reasoning: { enabled: true }
        }
      } as any);

      let fullResponse = "";
      let reasoningDetails: any = null;
      let currentCanvas: CanvasData | null = null;
      const aiMessageId = (Date.now() + 1).toString();
      
      // Initialize streaming message in local state
      setStreamingMessage({
        id: aiMessageId,
        role: 'ai',
        content: '',
        timestamp: new Date()
      });

      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content;
        const reasoning = (chunk.choices[0]?.delta as any)?.reasoning_details;
        
        if (reasoning) {
          reasoningDetails = reasoning;
        }

        if (content) {
          fullResponse += content;
          
          setStreamingMessage(prev => prev ? ({
            ...prev,
            content: fullResponse,
            reasoning_details: reasoningDetails
          }) : null);

          // Try to parse canvas data from the accumulating response
          const canvasMatch = fullResponse.match(/\[CANVAS_START:(code|markdown|preview):(.*?)\]([\s\S]*?)(?:\[CANVAS_END\]|$)/);
          
          if (canvasMatch) {
            const type = canvasMatch[1] as 'code' | 'markdown' | 'preview';
            const title = canvasMatch[2];
            const content = canvasMatch[3].trim();
            
            currentCanvas = { type, title, content };
            setCanvasData(currentCanvas);
            setIsCanvasOpen(true);
          }
        }
      }

      // Final save to Firestore
      console.log("Saving AI response to Firestore");
      const { cleanText } = parseCanvasContent(fullResponse);
      const aiMsgRef = doc(db, 'users', user.uid, 'sessions', currentSessionId, 'messages', aiMessageId);
      await setDoc(aiMsgRef, {
        id: aiMessageId,
        role: 'ai',
        content: cleanText || `He generado un artefacto: **${currentCanvas?.title || 'Sin título'}**`,
        reasoning_details: reasoningDetails,
        timestamp: Timestamp.now(),
        sessionId: currentSessionId,
        userId: user.uid
      });

      setStreamingMessage(null);

      // Reset exposure mode if active
      if (isExposureModeActive) {
        setIsExposureModeActive(false);
        setExposureStep(0);
      }

    } catch (err: any) {
      console.error("Error in handleSend:", err);
      setError('SERVICE_UNAVAILABLE');
    } finally {
      setIsLoading(false);
      setIsStreaming(false);
      setStreamingMessage(null);
    }
  };

  const clearChat = () => {
    setMessages([]);
    setError(null);
  };

  return (
    <div className="flex h-screen max-h-screen bg-[#0d0d0d] text-white overflow-hidden font-sans relative">
      {/* Sidebar Overlay */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <motion.aside
        initial={{ x: -300 }}
        animate={{ x: isSidebarOpen ? 0 : -300 }}
        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
        className={cn(
          "fixed top-0 left-0 bottom-0 w-[280px] bg-[#111] border-r border-zinc-800 z-50 flex flex-col shadow-2xl transition-all duration-300 lg:relative lg:translate-x-0",
          !isSidebarOpen && "lg:w-0 lg:border-none lg:opacity-0"
        )}
      >
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold text-lg tracking-tight">SAM IA</span>
          </div>
          <button 
            onClick={() => setIsSidebarOpen(false)}
            className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-400 lg:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4">
          <button
            onClick={createNewChat}
            className="w-full flex items-center gap-3 px-4 py-3 bg-zinc-800 hover:bg-zinc-700 rounded-xl transition-all text-sm font-medium group"
          >
            <Plus className="w-4 h-4 text-blue-400 group-hover:scale-110 transition-transform" />
            Nuevo Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 space-y-1 custom-scrollbar">
          <p className="px-4 py-2 text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Modelo de SAM</p>
          <div className="px-2 pb-4 space-y-1">
            {MODELS.map((model) => (
              <div
                key={model.id}
                onClick={() => setSelectedModel(model.id)}
                className={cn(
                  "group flex flex-col gap-0.5 px-4 py-3 rounded-xl cursor-pointer transition-all border",
                  selectedModel === model.id 
                    ? "bg-blue-600/10 text-blue-400 border-blue-500/30" 
                    : "hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border-transparent"
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">{model.name}</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-500 font-mono">{model.provider}</span>
                </div>
                <span className="text-[10px] opacity-70 leading-tight">{model.desc}</span>
              </div>
            ))}
          </div>

          <p className="px-4 py-2 text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Recientes</p>
          {sessions.map((session) => (
            <div
              key={session.id}
              onClick={() => switchSession(session.id)}
              className={cn(
                "group flex items-center gap-3 px-4 py-3 rounded-xl cursor-pointer transition-all relative",
                activeSessionId === session.id 
                  ? "bg-blue-600/10 text-blue-400 border border-blue-500/20" 
                  : "hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200"
              )}
            >
              <div className="flex-1 truncate text-sm font-medium">
                {session.title}
              </div>
              <button
                onClick={(e) => deleteSession(e, session.id)}
                className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-red-500/20 hover:text-red-400 rounded-lg transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="p-4 border-t border-zinc-800 space-y-4">
          {user ? (
            <div className="flex items-center gap-3 px-4 py-2 bg-zinc-800/50 rounded-xl mb-2">
              <img src={user.photoURL || ''} alt={user.displayName || ''} className="w-8 h-8 rounded-full border border-zinc-700" />
              <div className="flex-1 truncate">
                <p className="text-xs font-bold truncate">{user.displayName}</p>
                <p className="text-[10px] text-zinc-500 truncate">{user.email}</p>
              </div>
              <button onClick={logout} className="p-2 hover:bg-red-500/20 hover:text-red-400 rounded-lg transition-all" title="Cerrar Sesión">
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button 
              onClick={loginWithGoogle}
              className="w-full flex items-center gap-3 px-4 py-3 bg-blue-600 hover:bg-blue-700 rounded-xl transition-all text-sm font-bold shadow-lg shadow-blue-600/20"
            >
              <LogIn className="w-4 h-4" />
              Iniciar Sesión con Google
            </button>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between px-2">
              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Transparencia Glass</span>
              <span className="text-[10px] font-mono text-blue-400">{glassTransparency}%</span>
            </div>
            <input 
              type="range" 
              min="0" 
              max="100" 
              value={glassTransparency}
              onChange={(e) => setGlassTransparency(parseInt(e.target.value))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
            />
          </div>
          
          <button 
            onClick={() => setShowAboutModal(true)}
            className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-800 rounded-xl transition-all text-sm text-zinc-400 hover:text-zinc-200"
          >
            <Info className="w-4 h-4" />
            Acerca de SAM IA
          </button>
        </div>
      </motion.aside>

      <div className="flex-1 flex flex-col h-screen max-h-screen overflow-hidden relative">
        {/* Hidden Inputs */}
      <input 
        type="file" 
        ref={imageInputRef} 
        className="hidden" 
        accept="image/*" 
        multiple 
        onChange={(e) => handleFileChange(e, 'image')} 
      />
      <input 
        type="file" 
        ref={fileInputRef} 
        className="hidden" 
        onChange={(e) => handleFileChange(e, 'file')} 
      />
      <input 
        type="file" 
        ref={cameraInputRef} 
        className="hidden" 
        accept="image/*" 
        capture="environment" 
        onChange={(e) => handleFileChange(e, 'camera')} 
      />

      {/* Header */}
      <header className="px-4 py-3 flex items-center justify-between z-10 border-b border-zinc-800/50 backdrop-blur-md bg-[#0d0d0d]/80 sticky top-0">
        <div className="flex items-center gap-3">
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-2 hover:bg-zinc-800 rounded-xl text-zinc-400 transition-all active:scale-95"
          >
            <Menu className="w-6 h-6" />
          </button>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
              <Bot className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="font-bold text-sm tracking-tight">SAM IA</h1>
              <div className="flex items-center gap-1">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-[10px] text-zinc-500 font-medium uppercase tracking-wider">En línea</span>
              </div>
            </div>
          </div>
        </div>
        
        <div className="flex items-center gap-2">
          {canvasData && (
            <button 
              onClick={() => setIsCanvasOpen(!isCanvasOpen)}
              className={cn(
                "p-2 rounded-lg transition-all duration-200",
                isCanvasOpen ? "bg-blue-500/20 text-blue-400" : "text-zinc-400 hover:bg-zinc-800"
              )}
              title="Alternar Canvas"
            >
              <Layout className="w-5 h-5" />
            </button>
          )}
          {user && (
            <div className="flex items-center gap-2 px-3 py-1.5 bg-zinc-800/50 rounded-full border border-zinc-700">
              <img src={user.photoURL || ''} alt={user.displayName || ''} className="w-5 h-5 rounded-full" />
              <span className="text-xs font-medium text-zinc-300 hidden sm:inline">{user.displayName?.split(' ')[0]}</span>
            </div>
          )}
          <button className="p-2 hover:bg-zinc-800 rounded-lg transition-colors">
            <UserCircle className="w-6 h-6 text-zinc-400" />
          </button>
          <button className="p-2 hover:bg-zinc-800 rounded-lg transition-colors">
            <Globe className="w-6 h-6 text-zinc-400" />
          </button>
          {messages.length > 0 && (
            <button 
              onClick={clearChat}
              className="p-2 text-zinc-400 hover:text-red-400 hover:bg-red-900/20 rounded-lg transition-all duration-200"
              title="Limpiar chat"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          )}
        </div>
      </header>

      {/* About Modal */}
      <AnimatePresence>
        {showAboutModal && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="bg-[#1a1a1a] border border-zinc-800 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl"
            >
              <div className="p-6 border-b border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-blue-500/10 rounded-xl">
                    <Bot className="w-6 h-6 text-blue-400" />
                  </div>
                  <h3 className="text-xl font-semibold">Sobre SAM IA</h3>
                </div>
                <button 
                  onClick={() => setShowAboutModal(false)}
                  className="p-2 hover:bg-zinc-800 rounded-full transition-colors"
                >
                  <X className="w-5 h-5 text-zinc-400" />
                </button>
              </div>
              
              <div className="p-6 overflow-y-auto max-h-[70vh] space-y-6">
                <section className="space-y-3">
                  <h4 className="text-sm font-bold text-zinc-400 uppercase tracking-widest">La Plataforma</h4>
                  <p className="text-zinc-200 leading-relaxed">
                    SAM IA es una plataforma de inteligencia artificial de vanguardia diseñada para ofrecer soluciones innovadoras y asistencia personalizada en tiempo real.
                  </p>
                  <p className="text-zinc-200 leading-relaxed">
                    Esta plataforma ha sido creada y desarrollada por un equipo visionario compuesto por <span className="text-blue-400 font-medium">Samuel Casseres</span>, <span className="text-blue-400 font-medium">SAM VERCE CONTROLLER</span> y <span className="text-blue-400 font-medium">VC</span>. SAM representa la culminación de esfuerzos conjuntos para democratizar el acceso a tecnologías de IA avanzadas y seguras.
                  </p>
                </section>

                <section className="space-y-3 p-4 bg-blue-900/10 rounded-2xl border border-blue-900/20">
                  <div className="flex items-center gap-2 text-blue-400">
                    <Globe className="w-5 h-5" />
                    <h4 className="text-sm font-bold uppercase tracking-widest">Aviso de Servicio</h4>
                  </div>
                  <p className="text-xs text-blue-200/80 leading-relaxed">
                    Si SAM IA deja de funcionar es por falta de espacio en la nube de SAM VERCE CONTROLLER, solicitarle a Samuel un espacio personal 💻 para que puedas continuar usando nuestro servicio.
                  </p>
                </section>

                <section className="space-y-3 p-4 bg-zinc-900/50 rounded-2xl border border-zinc-800">
                  <div className="flex items-center gap-2 text-emerald-400">
                    <ShieldCheck className="w-5 h-5" />
                    <h4 className="text-sm font-bold uppercase tracking-widest">Términos y Condiciones</h4>
                  </div>
                  <div className="text-xs text-zinc-400 space-y-2 leading-relaxed">
                    <p>Al enviar cualquier mensaje a SAM IA, usted acepta los siguientes términos:</p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Las respuestas son generadas por modelos de lenguaje avanzados y pueden contener errores o imprecisiones.</li>
                      <li>El usuario es el único responsable del uso que haga de la información proporcionada por la IA.</li>
                      <li>SAM IA no se hace responsable por decisiones, acciones o consecuencias derivadas de sus respuestas.</li>
                      <li>Se prohíbe el uso de la plataforma para fines ilegales, dañinos o que violen la privacidad de terceros.</li>
                      <li>Los creadores se reservan el derecho de modificar o suspender el servicio en cualquier momento.</li>
                    </ul>
                  </div>
                </section>
              </div>

              <div className="p-6 border-t border-zinc-800">
                <button 
                  onClick={() => setShowAboutModal(false)}
                  className="w-full py-3 bg-white text-black font-semibold rounded-2xl hover:bg-zinc-200 transition-colors active:scale-[0.98]"
                >
                  Entendido
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error Modal */}
      <AnimatePresence>
        {showErrorModal && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-zinc-900 border border-zinc-800 rounded-3xl max-w-sm w-full p-8 text-center space-y-6 shadow-2xl"
            >
              <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto">
                <Bot className="w-10 h-10 text-red-500" />
              </div>
              <div className="space-y-2">
                <h3 className="text-2xl font-bold text-white tracking-tight">SAM ESTÁ FUERA DE SERVICIO</h3>
                <p className="text-zinc-400 text-sm leading-relaxed">
                  Esto puede deberse a la falta de espacio en la nube de SAM VERCE CONTROLLER. Por favor, solicita a Samuel un espacio personal 💻 para continuar.
                </p>
              </div>
              <button 
                onClick={handleCloseError}
                className="w-full py-4 bg-white text-black font-bold rounded-2xl hover:bg-zinc-200 transition-all active:scale-95"
              >
                Entendido
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Chat Area */}
        <main 
          ref={scrollRef}
          className={cn(
            "flex-1 overflow-y-auto px-4 py-4 md:px-0 scroll-smooth transition-all duration-300",
            isCanvasOpen ? "md:w-[40%] border-r border-zinc-800" : "w-full"
          )}
        >
          <div className="max-w-3xl mx-auto space-y-6">
            {!user ? (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-col items-center justify-center h-[60vh] text-center space-y-8"
              >
                <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center shadow-2xl shadow-blue-600/20 mb-4">
                  <Bot className="w-12 h-12 text-white" />
                </div>
                <div className="space-y-3">
                  <h2 className="text-3xl md:text-4xl font-bold text-white tracking-tight">
                    Bienvenido a SAM IA
                  </h2>
                  <p className="text-zinc-400 max-w-md mx-auto">
                    Inicia sesión para guardar tus conversaciones y acceder a funciones avanzadas de inteligencia artificial.
                  </p>
                </div>
                
                <button 
                  onClick={loginWithGoogle}
                  className="flex items-center gap-3 px-8 py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 transition-all text-lg font-bold shadow-xl shadow-blue-600/30 active:scale-95"
                >
                  <LogIn className="w-6 h-6" />
                  Continuar con Google
                </button>
              </motion.div>
            ) : messages.length === 0 ? (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center justify-center h-[60vh] text-center space-y-8"
            >
              <h2 className="text-3xl md:text-4xl font-semibold text-white tracking-tight">
                ¿En qué puedo ayudarte?
              </h2>
              
              <div className="flex flex-wrap justify-center gap-3 w-full max-w-2xl">
                <button 
                  onClick={() => imageInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 transition-all text-sm text-zinc-300"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-500" />
                  Crea una imagen
                </button>
                <button 
                  onClick={() => imageInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 transition-all text-sm text-zinc-300"
                >
                  <Bot className="w-4 h-4 text-blue-500" />
                  Analiza imágenes
                </button>
                <button className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 transition-all text-sm text-zinc-300">
                  Más
                </button>
              </div>
            </motion.div>
          ) : (
            <AnimatePresence initial={false}>
              {/* Exposure Mode Questions */}
              {isExposureModeActive && exposureStep > 0 && exposureStep < 4 && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-zinc-900/50 border border-purple-500/30 rounded-3xl p-6 my-4 space-y-6 shadow-xl backdrop-blur-sm"
                >
                  <div className="flex items-center gap-3 text-purple-400 mb-2">
                    <Sparkles className="w-5 h-5" />
                    <h3 className="font-bold uppercase tracking-widest text-sm">Configurador de Exposición</h3>
                  </div>

                  {exposureStep === 1 && (
                    <div className="space-y-4">
                      <p className="text-zinc-200 font-medium">¿Tu exposición es investigación o algo bien estructurado pero consultado?</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <button
                          onClick={() => {
                            setExposureConfig(prev => ({ ...prev, type: 'investigación' }));
                            setExposureStep(2);
                          }}
                          className="p-4 bg-zinc-800 border border-zinc-700 rounded-2xl hover:border-purple-500 hover:bg-zinc-800/80 transition-all text-left group"
                        >
                          <h4 className="font-bold text-white group-hover:text-purple-400 transition-colors">Investigado</h4>
                          <p className="text-xs text-zinc-400 mt-1">Investigación súper larga buscando cada detalle sobre el tema.</p>
                        </button>
                        <button
                          onClick={() => {
                            setExposureConfig(prev => ({ ...prev, type: 'consulta' }));
                            setExposureStep(2);
                          }}
                          className="p-4 bg-zinc-800 border border-zinc-700 rounded-2xl hover:border-purple-500 hover:bg-zinc-800/80 transition-all text-left group"
                        >
                          <h4 className="font-bold text-white group-hover:text-purple-400 transition-colors">Consulta</h4>
                          <p className="text-xs text-zinc-400 mt-1">Bien estructurada pero solo lo más importante.</p>
                        </button>
                      </div>
                    </div>
                  )}

                  {exposureStep === 2 && (
                    <div className="space-y-4">
                      <p className="text-zinc-200 font-medium">¿Quieres que tu exposición contenga contenido adicional?</p>
                      <div className="flex gap-4">
                        <button
                          onClick={() => {
                            setExposureConfig(prev => ({ ...prev, extra: 'sí' }));
                            setExposureStep(3);
                          }}
                          className="flex-1 py-3 bg-zinc-800 border border-zinc-700 rounded-xl hover:border-purple-500 text-white font-bold transition-all"
                        >
                          Sí
                        </button>
                        <button
                          onClick={() => {
                            setExposureConfig(prev => ({ ...prev, extra: 'no' }));
                            setExposureStep(3);
                          }}
                          className="flex-1 py-3 bg-zinc-800 border border-zinc-700 rounded-xl hover:border-purple-500 text-white font-bold transition-all"
                        >
                          No
                        </button>
                      </div>
                    </div>
                  )}

                  {exposureStep === 3 && (
                    <div className="space-y-4">
                      <p className="text-zinc-200 font-medium">¿En qué tono quieres que sea?</p>
                      <div className="flex gap-4">
                        <button
                          onClick={() => {
                            setExposureConfig(prev => ({ ...prev, tone: 'natural' }));
                            setExposureStep(4);
                          }}
                          className="flex-1 py-3 bg-zinc-800 border border-zinc-700 rounded-xl hover:border-purple-500 text-white font-bold transition-all"
                        >
                          Natural
                        </button>
                        <button
                          onClick={() => {
                            setExposureConfig(prev => ({ ...prev, tone: 'formal' }));
                            setExposureStep(4);
                          }}
                          className="flex-1 py-3 bg-zinc-800 border border-zinc-700 rounded-xl hover:border-purple-500 text-white font-bold transition-all"
                        >
                          Formal
                        </button>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}

              {[...messages, ...(streamingMessage ? [streamingMessage] : [])].map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    "flex gap-4 py-4 group",
                    msg.role === 'user' ? "justify-end" : "justify-start"
                  )}
                >
                  <div className={cn(
                    "space-y-1",
                    msg.role === 'user' ? "max-w-[85%] items-end" : "w-full items-start"
                  )}>
                    {msg.files && msg.role === 'user' && (
                      <div className="flex flex-wrap gap-2 mb-2 justify-end">
                        {msg.files.map((file, i) => (
                          <div key={i} className="relative group">
                            {file.mimeType.startsWith('image/') ? (
                              <img 
                                src={`data:${file.mimeType};base64,${file.data}`} 
                                alt="upload" 
                                className="w-32 h-32 object-cover rounded-xl border border-zinc-700 shadow-lg"
                              />
                            ) : (
                              <div className="w-32 h-32 bg-zinc-800 rounded-xl border border-zinc-700 flex flex-col items-center justify-center p-2 text-center">
                                <FileText className="w-8 h-8 text-zinc-400 mb-1" />
                                <span className="text-[10px] text-zinc-300 truncate w-full">{file.name}</span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className={cn(
                      "text-base leading-relaxed",
                      msg.role === 'user' 
                        ? "px-4 py-2 rounded-2xl bg-zinc-800 text-zinc-100" 
                        : "text-zinc-200 py-1"
                    )}>
                      {msg.role === 'ai' && msg.content.includes('He generado un artefacto:') ? (
                        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 my-2 flex items-center justify-between group/artifact hover:border-blue-500/50 transition-all cursor-pointer"
                          onClick={() => setIsCanvasOpen(true)}
                        >
                          <div className="flex items-center gap-3">
                            <div className="p-2 bg-blue-500/10 rounded-lg">
                              <Layout className="w-5 h-5 text-blue-400" />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-zinc-100">Artefacto Generado</p>
                              <p className="text-xs text-zinc-500">{msg.content.split('**')[1] || 'Ver resultado'}</p>
                            </div>
                          </div>
                          <div className="p-2 bg-zinc-800 rounded-lg group-hover/artifact:bg-blue-500 transition-all">
                            <Eye className="w-4 h-4 text-zinc-400 group-hover/artifact:text-white" />
                          </div>
                        </div>
                      ) : (
                        <div className="markdown-body prose prose-invert max-w-none">
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          )}

          {isLoading && !streamingMessage && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex gap-4 py-4"
            >
              <div className="flex items-center gap-1.5 py-2">
                <div className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-bounce [animation-delay:-0.3s]" />
                <div className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-bounce [animation-delay:-0.15s]" />
                <div className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-bounce" />
              </div>
            </motion.div>
          )}
        </div>
      </main>

      {/* Canvas Side Panel */}
      <AnimatePresence>
        {isCanvasOpen && canvasData && (
          <motion.div
            initial={{ x: '100%', opacity: 0 }}
            animate={{ 
              x: 0, 
              opacity: 1,
              width: isCanvasMaximized ? '100%' : '60%'
            }}
            exit={{ x: '100%', opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className={cn(
              "absolute inset-y-0 right-0 bg-[#0d0d0d] z-40 flex flex-col border-l border-zinc-800 shadow-2xl transition-all duration-300",
              isCanvasMaximized ? "w-full" : "w-full md:w-[60%]"
            )}
          >
            {/* Canvas Header */}
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between bg-[#111]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-500/10 rounded-lg">
                  {canvasData.type === 'code' ? <Code className="w-4 h-4 text-blue-400" /> : 
                   canvasData.type === 'preview' ? <Eye className="w-4 h-4 text-emerald-400" /> :
                   <FileText className="w-4 h-4 text-purple-400" />}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100 truncate max-w-[200px]">
                    {canvasData.title}
                  </h3>
                  <p className="text-[10px] text-zinc-500 uppercase tracking-wider font-bold">
                    {canvasData.type} {isStreaming && <span className="ml-2 text-blue-400 animate-pulse">Escribiendo...</span>}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {canvasData.type === 'preview' && (
                  <div className="flex bg-zinc-800 rounded-lg p-1 mr-2">
                    <button
                      onClick={() => setCanvasView('code')}
                      className={cn(
                        "px-3 py-1 text-xs rounded-md transition-all",
                        canvasView === 'code' ? "bg-zinc-700 text-white shadow-sm" : "text-zinc-400 hover:text-zinc-200"
                      )}
                    >
                      Código
                    </button>
                    <button
                      onClick={() => setCanvasView('preview')}
                      className={cn(
                        "px-3 py-1 text-xs rounded-md transition-all",
                        canvasView === 'preview' ? "bg-zinc-700 text-white shadow-sm" : "text-zinc-400 hover:text-zinc-200"
                      )}
                    >
                      Vista Previa
                    </button>
                  </div>
                )}
                
                <button 
                  onClick={() => {
                    navigator.clipboard.writeText(canvasData.content);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors"
                  title="Copiar"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>
                <button 
                  onClick={() => {
                    const blob = new Blob([canvasData.content], { type: 'text/plain' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${canvasData.title.replace(/\s+/g, '_').toLowerCase()}.${canvasData.type === 'preview' ? 'html' : 'txt'}`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  }}
                  className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors" 
                  title="Descargar"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button 
                  onClick={() => {
                    const el = document.querySelector('iframe');
                    if (el && canvasView === 'preview') {
                      el.requestFullscreen();
                    } else {
                      setIsCanvasMaximized(!isCanvasMaximized);
                    }
                  }}
                  className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors"
                  title={isCanvasMaximized ? "Minimizar" : "Pantalla Completa"}
                >
                  {isCanvasMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
                <div className="w-px h-4 bg-zinc-800 mx-1" />
                <button 
                  onClick={() => {
                    setIsCanvasOpen(false);
                    setIsCanvasMaximized(false);
                  }}
                  className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Canvas Content */}
            <div className="flex-1 overflow-hidden relative">
              {canvasView === 'code' || canvasData.type !== 'preview' ? (
                <div className="h-full overflow-auto bg-[#1e1e1e]">
                  <SyntaxHighlighter
                    language={canvasData.type === 'code' ? 'javascript' : 'markdown'}
                    style={vscDarkPlus}
                    customStyle={{
                      margin: 0,
                      padding: '1.5rem',
                      fontSize: '13px',
                      lineHeight: '1.6',
                      background: 'transparent',
                    }}
                    showLineNumbers
                  >
                    {canvasData.content}
                  </SyntaxHighlighter>
                </div>
              ) : (
                <iframe
                  srcDoc={canvasData.content}
                  title="Canvas Preview"
                  className="w-full h-full bg-white"
                  sandbox="allow-scripts"
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>

      {/* Input Area */}
      <footer className="p-4 md:pb-8 bg-gradient-to-t from-[#0d0d0d] via-[#0d0d0d] to-transparent">
        <div className="max-w-3xl mx-auto relative">
          
          {/* File Previews */}
          <AnimatePresence>
            {selectedFiles.length > 0 && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="flex flex-wrap gap-2 mb-3 px-2"
              >
                {selectedFiles.map((file, i) => (
                  <div key={i} className="relative group">
                    {file.preview ? (
                      <img 
                        src={file.preview} 
                        alt="preview" 
                        className="w-16 h-16 object-cover rounded-xl border border-zinc-700 shadow-lg"
                      />
                    ) : (
                      <div className="w-16 h-16 bg-zinc-800 rounded-xl border border-zinc-700 flex items-center justify-center">
                        <FileText className="w-6 h-6 text-zinc-400" />
                      </div>
                    )}
                    <button 
                      onClick={() => removeFile(i)}
                      className="absolute -top-1.5 -right-1.5 bg-zinc-900 text-white rounded-full p-0.5 border border-zinc-700 hover:bg-zinc-800 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          <form 
            onSubmit={handleSend}
            className="relative flex items-center rounded-[32px] border border-white/10 transition-all px-4 py-2 shadow-2xl overflow-hidden"
            style={{
              backgroundColor: `rgba(24, 24, 27, ${glassTransparency / 100})`,
              backdropFilter: `blur(${glassTransparency / 5}px)`,
            }}
          >
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setShowAddMenu(!showAddMenu)}
                className={cn(
                  "p-2 text-zinc-400 hover:text-white transition-all",
                  showAddMenu && "rotate-45 text-white"
                )}
              >
                <Plus className="w-6 h-6" />
              </button>

              {/* Add Menu */}
              <AnimatePresence>
                {showAddMenu && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9, y: -10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: -10 }}
                    className="absolute bottom-full left-0 mb-4 bg-[#1a1a1a] border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden min-w-[180px] z-50"
                  >
                    <button 
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-800 transition-colors text-sm text-zinc-200"
                    >
                      <ImageIcon className="w-4 h-4 text-emerald-500" />
                      Subir imagen
                    </button>
                    <button 
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-800 transition-colors text-sm text-zinc-200"
                    >
                      <FileText className="w-4 h-4 text-blue-500" />
                      Subir archivo
                    </button>
                    <button 
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-800 transition-colors text-sm text-zinc-200"
                    >
                      <Camera className="w-4 h-4 text-purple-500" />
                      Usar cámara
                    </button>
                    <div className="h-px bg-zinc-800 mx-2 my-1" />
                    <button 
                      type="button"
                      onClick={() => {
                        setIsCanvasModeActive(!isCanvasModeActive);
                        if (!isCanvasModeActive) setIsExposureModeActive(false);
                        setShowAddMenu(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-zinc-800 transition-colors text-sm text-zinc-200"
                    >
                      <div className="flex items-center gap-3">
                        <Layout className={cn("w-4 h-4", isCanvasModeActive ? "text-blue-400" : "text-zinc-500")} />
                        <span>Modo Canvas</span>
                      </div>
                      <div className={cn(
                        "w-8 h-4 rounded-full transition-colors relative",
                        isCanvasModeActive ? "bg-blue-600" : "bg-zinc-700"
                      )}>
                        <div className={cn(
                          "absolute top-1 w-2 h-2 rounded-full bg-white transition-all",
                          isCanvasModeActive ? "right-1" : "left-1"
                        )} />
                      </div>
                    </button>
                    <button 
                      type="button"
                      onClick={() => {
                        setIsExposureModeActive(!isExposureModeActive);
                        if (!isExposureModeActive) {
                          setExposureStep(1);
                        } else {
                          setExposureStep(0);
                        }
                        setShowAddMenu(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-zinc-800 transition-colors text-sm text-zinc-200"
                    >
                      <div className="flex items-center gap-3">
                        <Sparkles className={cn("w-4 h-4", isExposureModeActive ? "text-purple-400" : "text-zinc-500")} />
                        <span>Crear Exposición</span>
                      </div>
                      <div className={cn(
                        "w-8 h-4 rounded-full transition-colors relative",
                        isExposureModeActive ? "bg-purple-600" : "bg-zinc-700"
                      )}>
                        <div className={cn(
                          "absolute top-1 w-2 h-2 rounded-full bg-white transition-all",
                          isExposureModeActive ? "right-1" : "left-1"
                        )} />
                      </div>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Preguntar a SAM IA..."
              className="flex-1 bg-transparent text-white placeholder-zinc-500 px-3 py-2 focus:outline-none resize-none text-[16px]"
            />
            
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="p-2 text-zinc-400 hover:text-white transition-colors"
              >
                <Mic className="w-6 h-6" />
              </button>
              
              {(input.trim() || selectedFiles.length > 0) ? (
                <button
                  type="submit"
                  disabled={isLoading}
                  className="p-2 bg-white text-black rounded-full hover:bg-zinc-200 transition-all active:scale-95 disabled:opacity-50"
                >
                  {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                </button>
              ) : (
                <div className="p-2 bg-blue-600 rounded-full">
                  <div className="flex items-center gap-0.5 h-5">
                    <div className="w-0.5 h-2 bg-white rounded-full animate-pulse" />
                    <div className="w-0.5 h-4 bg-white rounded-full animate-pulse [animation-delay:0.1s]" />
                    <div className="w-0.5 h-3 bg-white rounded-full animate-pulse [animation-delay:0.2s]" />
                    <div className="w-0.5 h-4 bg-white rounded-full animate-pulse [animation-delay:0.3s]" />
                    <div className="w-0.5 h-2 bg-white rounded-full animate-pulse [animation-delay:0.4s]" />
                  </div>
                </div>
              )}
            </div>
          </form>
          <p className="text-[11px] text-zinc-500 text-center mt-3 font-medium">
            SAM IA puede cometer errores. Considera verificar la información importante.
          </p>
        </div>
      </footer>
    </div>
  </div>
);
}
