import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { go } from '../route';

interface RecordingControls {
  listening: boolean;
  setListening: (value: boolean) => void;
  toggle: () => void;
  bind: (handler: () => void) => () => void;
  takePending: () => boolean;
}

const RecordingContext = createContext<RecordingControls | null>(null);

export function RecordingProvider({ children }: { children: ReactNode }) {
  const [listening, setListeningState] = useState(false);
  const handler = useRef<(() => void) | null>(null);
  const pending = useRef(false);
  const api = useRef({
    setListening: (value: boolean) => setListeningState(value),
    toggle: () => {
      if (handler.current) handler.current();
      else {
        pending.current = true;
        go({ name: 'record', sessionId: null });
      }
    },
    bind: (next: () => void) => {
      handler.current = next;
      return () => {
        if (handler.current === next) handler.current = null;
      };
    },
    takePending: () => {
      const armed = pending.current;
      pending.current = false;
      return armed;
    },
  });
  const value: RecordingControls = { ...api.current, listening };
  return <RecordingContext.Provider value={value}>{children}</RecordingContext.Provider>;
}

export function useRecording(): RecordingControls {
  const controls = useContext(RecordingContext);
  if (!controls) throw new Error('Recording is not available.');
  return controls;
}
