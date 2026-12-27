import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

interface ChatSidebarContextValue {
  open: boolean;
  preset: { text: string; autoSend: boolean; nonce: number } | null;
  openChat: (presetPrompt?: string, autoSend?: boolean) => void;
  closeChat: () => void;
  toggleChat: () => void;
}

const ChatSidebarContext = createContext<ChatSidebarContextValue | null>(null);

export const ChatSidebarProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<{ text: string; autoSend: boolean; nonce: number } | null>(null);

  const openChat = useCallback((presetPrompt?: string, autoSend = false) => {
    setOpen(true);
    if (presetPrompt) setPreset({ text: presetPrompt, autoSend, nonce: Date.now() + Math.random() });
  }, []);
  const closeChat = useCallback(() => setOpen(false), []);
  const toggleChat = useCallback(() => setOpen((v) => !v), []);

  const value = useMemo(() => ({ open, preset, openChat, closeChat, toggleChat }), [open, preset, openChat, closeChat, toggleChat]);
  return <ChatSidebarContext.Provider value={value}>{children}</ChatSidebarContext.Provider>;
};

export function useChatSidebar(): ChatSidebarContextValue {
  const ctx = useContext(ChatSidebarContext);
  if (!ctx) throw new Error('useChatSidebar must be used within ChatSidebarProvider');
  return ctx;
}
