import { useEffect, useRef, useState } from 'react';
import { createId } from '@core/domain/ids';
import { INITIAL_VAD, nextVad, rmsPcm16 } from '@core/domain/vad';
import { commandChip, signingRequiresTap, VOICE_COMMAND_HELP } from '@core/domain/benchCommands';
import { interpretHeard } from '@core/domain/heard';
import { findStep } from '@core/domain/protocol';
import { addTimer, deleteUtterance, editPhotoCaption, reconcileTimers, renameSession, setSectionLock, settleLatestTimer } from '@core/domain/session';
import { commitSegment, joinDictation, openGate, receiveUtterance, scratchLastParagraph, undoSnapshot } from '@core/domain/voiceControl';
import { reduceVoice, voiceIndicator, type VoicePhase, type VoiceSurface } from '@core/domain/voiceState';
import { parseSpokenTable } from '@core/domain/spokenTable';
import { floatToPcm16 } from '@core/domain/wav';
import { recordingChrome } from '@core/domain/presentation';
import { defaultExperimentTitle } from './startEntry';
import { speechModelById } from '@core/domain/speechModels';
import { buildAsrPrompt } from '@core/domain/vocabulary';
import { encodeWav, resampleFloat32 } from '@core/domain/wav';
import { transcribeClip } from '@core/services/capture/transcribeClip';
import type { ElnSectionId, SectionId, SessionRecord, TimerEvent, VocabularyEntry } from '@core/domain/types';
import { announce, cue, flash, offerUndo, trackedSave } from '../a11y';
import { AutosaveNote } from '../Autosave';
import { BenchRecorder } from '../audio/recorder';
import { useNotebook } from '../notebook';
import { storeAttachment } from '../files';
import { attachPhoto, PhotoFigures, useEntryPhotos } from '../photos';
import { go } from '../route';
import { transcribeSamples } from '../speech/whisperWeb';

const SECTIONS: ElnSectionId[] = ['objective', 'materials', 'procedure', 'observations', 'results', 'conclusion'];
const LABELS: Record<ElnSectionId, string> = {
  objective: 'Objective',
  materials: 'Materials',
  procedure: 'Procedure',
  observations: 'Observations',
  results: 'Results',
  conclusion: 'Conclusion',
};
const LEGACY: Record<ElnSectionId, SectionId> = {
  objective: 'note',
  materials: 'material',
  procedure: 'procedure',
  observations: 'observation',
  results: 'result',
  conclusion: 'note',
};
const BAR_COUNT = 24;
const IDLE_LEVEL = 3;

export function RecordScreen({ sessionId }: { sessionId: string | null }) {
  const db = useNotebook();
  const [section, setSection] = useState<ElnSectionId>('objective');
  const [phase, setPhase] = useState<VoicePhase>('off');
  const [listening, setListening] = useState(false);
  const [writing, setWriting] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [status, setStatus] = useState('Ready');
  const [lines, setLines] = useState<Array<{ id: string; section: string; text: string }>>([]);
  const [title, setTitle] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [entryId, setEntryId] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [hasContent, setHasContent] = useState(false);
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(IDLE_LEVEL));
  const levelsRef = useRef<number[]>(Array(BAR_COUNT).fill(IDLE_LEVEL));
  const vadRef = useRef(INITIAL_VAD);
  const clipLock = useRef(false);
  const benchRef = useRef(false);
  const stepRef = useRef(0);
  const [chip, setChip] = useState<string | null>(null);
  const [bench, setBench] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [wake, setWake] = useState<'on' | 'off' | 'unknown'>('unknown');
  const [caption, setCaption] = useState('');
  const [timers, setTimers] = useState<TimerEvent[]>([]);
  const [paused, setPaused] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [protocolSteps, setProtocolSteps] = useState<Array<{ number: string; text: string }>>([]);
  const pausedRef = useRef(false);
  const [saved, setSaved] = useState<SessionRecord | null>(null);
  const photos = useEntryPhotos(db, saved);
  const recordRef = useRef<SessionRecord | null>(null);
  const vocabRef = useRef<VocabularyEntry[]>([]);
  const recorderRef = useRef(new BenchRecorder());
  const listeningRef = useRef(false);
  const phaseRef = useRef<VoicePhase>('off');
  const writingRef = useRef(false);
  const gateRef = useRef(openGate(typeof localStorage === 'undefined' || localStorage.getItem('voice-require-start') !== '0'));
  const undoRef = useRef<SessionRecord[]>([]);
  const sectionRef = useRef<ElnSectionId>('objective');
  const tableNextRef = useRef(false);
  const ingestRef = useRef<(text: string) => Promise<void>>(async () => undefined);

  useEffect(() => {
    let active = true;
    void (async () => {
      vocabRef.current = await db.listVocabulary();
      if (!sessionId) {
        go({ name: 'home' });
        return;
      }
      const loaded = await db.getSession(sessionId);
      if (!active) return;
      if (!loaded) {
        go({ name: 'home' });
        return;
      }
      if (loaded.status === 'signed') {
        go({ name: 'entry', id: loaded.id, phase: 'review' });
        return;
      }
      const template = loaded.eln?.templateName || 'Note';
      const experiment = displayTitle(loaded.title, template);
      let next = loaded;
      if (experiment !== loaded.title || !loaded.eln?.openSection) {
        const now = new Date().toISOString();
        next = experiment === loaded.title ? loaded : renameSession(loaded, experiment, now);
        if (next.eln && !next.eln.openSection) next = { ...next, eln: { ...next.eln, openSection: 'objective' } };
        await trackedSave(() => db.saveSession(next));
      }
      if (!active) return;
      recordRef.current = next;
      setSaved(next);
      setProtocolSteps(next.eln?.steps.map((step) => ({ number: step.number, text: step.text })) ?? []);
      setTitle(next.title);
      setEntryId(next.eln?.entryId || 'Note');
      setTemplateName(template);
      setLines(feedLines(next));
      setHasContent(entryHasContent(next));
      setTimers(next.timers ?? []);
      setSection(next.eln?.openSection || 'objective');
    })();
    return () => {
      active = false;
    };
  }, [db, sessionId]);

  useEffect(() => {
    if (!listening) return;
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [listening]);

  useEffect(() => {
    const row = document.querySelector<HTMLElement>('#record-screen .chips.scroll');
    const chip = row?.querySelector<HTMLElement>('.chip.on');
    if (!row || !chip) return;
    const rowBox = row.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    if (chipBox.left < rowBox.left + 12) row.scrollLeft -= rowBox.left + 20 - chipBox.left;
    else if (chipBox.right > rowBox.right - 12) row.scrollLeft += chipBox.right - (rowBox.right - 20);
  }, [section]);

  useEffect(() => {
    if (!listening) {
      levelsRef.current = Array(BAR_COUNT).fill(IDLE_LEVEL);
      setLevels(levelsRef.current.slice());
      return;
    }
    const timer = window.setInterval(() => setLevels(levelsRef.current.slice()), 50);
    return () => window.clearInterval(timer);
  }, [listening]);

  async function choose(next: ElnSectionId) {
    setSection(next);
    const current = recordRef.current;
    if (!current || current.status === 'signed') return;
    const now = new Date().toISOString();
    let updated = setSectionLock(current, LEGACY[next], 'button', now);
    if (updated.eln) updated = { ...updated, eln: { ...updated.eln, openSection: next } };
    recordRef.current = updated;
    await trackedSave(() => db.saveSession(updated));
  }

  async function begin() {
    if (listeningRef.current || !recordRef.current || recordRef.current.status === 'signed') return;
    try {
      const writingNow = writingRef.current || !requireStart();
      if (!requireStart()) gateRef.current = { requireStart: false, writing: true, chunks: [] };
      publish(reduceVoice('off', writingNow ? 'start-recording' : 'listen'));
      if (writingNow) cue('start');
      else announce('Listening. Commands only.');
      const current = recordRef.current;
      if (current) void trackedSave(() => db.saveSession(current));
      vadRef.current = INITIAL_VAD;
      await recorderRef.current.start((frame, sampleRate) => {
        let sum = 0;
        const step = Math.max(1, Math.floor(frame.length / 48));
        let count = 0;
        for (let index = 0; index < frame.length; index += step) {
          const sample = frame[index] ?? 0;
          sum += sample * sample;
          count += 1;
        }
        const rms = Math.sqrt(sum / Math.max(1, count));
        const height = IDLE_LEVEL + Math.min(42, Math.pow(Math.min(1, rms), 0.55) * 78);
        const next = levelsRef.current.slice(1);
        next.push(height);
        levelsRef.current = next;
        const pcm = floatToPcm16(frame);
        const vad = nextVad(vadRef.current, rmsPcm16(pcm), (frame.length / Math.max(1, sampleRate)) * 1000);
        vadRef.current = vad.state;
        if (vad.speechEnded || recorderRef.current.pendingSeconds() > 12) void consume(true);
      }, () => { void interrupt(); });
    } catch (error) {
      publish(reduceVoice('listening', 'stop-listening'));
      setStatus(error instanceof Error ? error.message : 'Microphone unavailable.');
    }
  }

  async function finish() {
    await stopListening();
  }

  function requireStart(): boolean {
    return localStorage.getItem('voice-require-start') !== '0';
  }

  function remember() {
    const current = recordRef.current;
    if (current) undoRef.current = [...undoRef.current.slice(-19), current];
  }

  function publish(view: VoiceSurface) {
    phaseRef.current = view.phase;
    setPhase(view.phase);
    const live = view.phase === 'listening' || view.phase === 'recording';
    listeningRef.current = live;
    writingRef.current = view.phase === 'recording';
    setListening(live);
    setWriting(view.phase === 'recording');
    setInterrupted(view.phase === 'paused-needs-tap');
    setStatus(view.indicator);
    if (view.banner) {
      setChip(view.banner);
      flash(view.banner);
      window.setTimeout(() => setChip((current) => (current === view.banner ? null : current)), 2800);
    }
  }

  async function interrupt() {
    if (phaseRef.current === 'off' || phaseRef.current === 'paused-needs-tap') return;
    const partial = joinDictation(gateRef.current.chunks);
    gateRef.current = { ...gateRef.current, writing: false, chunks: [] };
    await recorderRef.current.stop();
    publish(reduceVoice(phaseRef.current, 'interrupt'));
    if (partial) await saveParagraph(partial);
  }

  async function stopListening() {
    if (writingRef.current) await closeGate();
    if (listeningRef.current) await recorderRef.current.stop();
    publish(reduceVoice(phaseRef.current === 'paused-needs-tap' ? 'listening' : phaseRef.current, 'stop-listening'));
  }

  async function startWriting() {
    if (listeningRef.current) {
      gateRef.current = { requireStart: requireStart(), writing: true, chunks: [] };
      publish(reduceVoice('listening', 'start-recording'));
      cue('start');
      return;
    }
    writingRef.current = true;
    gateRef.current = { requireStart: requireStart(), writing: true, chunks: [] };
    await begin();
  }

  async function closeGate() {
    await consume(true);
    if (phaseRef.current !== 'recording') return;
    const decision = receiveUtterance(gateRef.current, 'stop recording', localStorage.getItem('voice-commands') !== '0');
    gateRef.current = decision.gate;
    if (decision.paragraph) await saveParagraph(decision.paragraph);
    publish(reduceVoice('recording', 'stop-recording'));
    cue('stop');
  }

  async function saveParagraph(text: string) {
    const current = recordRef.current;
    if (!current || !text.trim()) return;
    remember();
    const now = new Date().toISOString();
    const asTable = tableNextRef.current || /\blane\b/i.test(text);
    tableNextRef.current = false;
    if (asTable && current.eln && !benchRef.current) {
      const parsed = parseSpokenTable(text, {
        presets: current.eln.columnPresets ?? [],
        section: sectionRef.current,
        vocabulary: vocabRef.current,
        nextId: createId,
      });
      if (parsed) {
        const heard = interpretHeard(current, {
          rawText: text,
          vocabulary: vocabRef.current,
          startedAt: now,
          endedAt: now,
          confidence: null,
          audioUri: null,
          audioStartMs: null,
          audioEndMs: null,
          createdBy: 'speech',
        }, { next: createId }, { commandsEnabled: false, benchStep: null });
        recordRef.current = heard.record;
        setSaved(heard.record);
        await trackedSave(() => db.saveSession(heard.record));
        setLines(feedLines(heard.record));
        setHasContent(entryHasContent(heard.record));
        setChip('Table');
        return;
      }
    }
    const next = commitSegment(current, text, {
      benchStep: benchRef.current ? stepNumber() : null,
      now,
      nextId: createId,
      openSection: sectionRef.current,
    });
    recordRef.current = next;
    setSaved(next);
    await trackedSave(() => db.saveSession(next));
    setLines(feedLines(next));
    setHasContent(entryHasContent(next));
    setSection(next.eln?.openSection || sectionRef.current);
  }

  async function runCommand(command: NonNullable<ReturnType<typeof receiveUtterance>['command']>) {
    if (command.type === 'start-recording') {
      publish(reduceVoice(phaseRef.current === 'recording' ? 'recording' : 'listening', 'start-recording'));
      cue('start');
      return;
    }
    if (command.type === 'stop-recording') {
      publish(reduceVoice(phaseRef.current, 'stop-recording'));
      cue('stop');
      return;
    }
    if (command.type === 'stop-listening') {
      await stopListening();
      return;
    }
    const chipText = commandChip(command);
    setChip(chipText);
    flash(chipText);
    cue(command.type === 'start-timer' || command.type === 'cancel-timer' ? 'timer' : 'command');
    if (command.type === 'next-step') {
      const label = moveStep(1);
      if (label) announce(`Step changed. ${label}`);
      return;
    }
    if (command.type === 'previous-step') {
      const label = moveStep(-1);
      if (label) announce(`Step changed. ${label}`);
      return;
    }
    if (command.type === 'go-step') {
      const steps = recordRef.current?.eln?.steps ?? [];
      const match = findStep(steps, command.step);
      const index = match ? steps.findIndex((step) => step.id === match.id) : -1;
      if (index < 0) {
        announce(`No step ${command.step}`);
        return;
      }
      stepRef.current = index;
      setStepIndex(index);
      benchRef.current = true;
      setBench(true);
      announce(`Step ${index + 1} of ${steps.length}`);
      return;
    }
    if (command.type === 'go-section') {
      await choose(command.section);
      announce(`Go to ${command.section}`);
      return;
    }
    if (command.type === 'go-cycler') {
      document.getElementById('cycler')?.scrollIntoView({ block: 'start' });
      announce('Cycler program');
      return;
    }
    if (command.type === 'enter-bench') {
      benchRef.current = true;
      setBench(true);
      announce('Bench mode');
      return;
    }
    if (command.type === 'exit-bench') {
      benchRef.current = false;
      setBench(false);
      announce('Left bench mode');
      return;
    }
    if (command.type === 'new-table') {
      tableNextRef.current = true;
      announce('New table. Dictate the rows, then say stop recording.');
      if (!writingRef.current) await startWriting();
      return;
    }
    if (command.type === 'take-photo') {
      const input = document.getElementById('entry-photo') ?? document.getElementById('entry-photo-voice');
      if (input instanceof HTMLInputElement) input.click();
      announce('Photo. Tap the camera button if it did not open.');
      return;
    }
    if (command.type === 'start-timer' || command.type === 'cancel-timer') {
      const current = recordRef.current;
      if (!current) return;
      remember();
      const now = new Date().toISOString();
      const next = command.type === 'start-timer'
        ? addTimer(current, {
          id: createId(),
          sessionId: current.id,
          label: command.label,
          durationMs: command.minutes * 60_000,
          startedAt: now,
          endedAt: null,
          status: 'running',
          source: 'voice',
          commandId: null,
          notificationId: null,
        }, now)
        : settleLatestTimer(current, 'cancelled', now);
      recordRef.current = next;
      setSaved(next);
      setTimers(next.timers);
      await trackedSave(() => db.saveSession(next));
      if (command.type === 'start-timer') announce(`Timer ${command.label}`);
      else announce('Timer cancelled');
      return;
    }
    if (command.type === 'review') {
      if (sessionId) go({ name: 'review', id: sessionId });
      announce('Review');
      return;
    }
    if (command.type === 'export') {
      if (recordRef.current?.status === 'signed' && sessionId) go({ name: 'export', id: sessionId });
      else announce('Sign the entry before export. Signing needs a tap.');
      return;
    }
    if (command.type === 'sign-entry') {
      if (signingRequiresTap(command) && sessionId) go({ name: 'review', id: sessionId });
      announce('Signing needs a tap.');
      return;
    }
    if (command.type === 'scratch-that') {
      const current = recordRef.current;
      if (!current) return;
      const snapshot = current;
      const next = scratchLastParagraph(current, new Date().toISOString());
      recordRef.current = next;
      setSaved(next);
      setLines(feedLines(next));
      await trackedSave(() => db.saveSession(next));
      offerUndo('Last paragraph removed', async () => {
        recordRef.current = snapshot;
        setSaved(snapshot);
        setLines(feedLines(snapshot));
        await trackedSave(() => db.saveSession(snapshot));
      });
      announce('Last paragraph removed');
      return;
    }
    if (command.type === 'undo') {
      const undone = undoSnapshot(undoRef.current);
      undoRef.current = undone.stack;
      const restored = undone.record;
      if (!restored) {
        announce('Nothing to undo');
        return;
      }
      recordRef.current = restored;
      setSaved(restored);
      setLines(feedLines(restored));
      setTimers(restored.timers);
      await trackedSave(() => db.saveSession(restored));
      announce('Undone');
      return;
    }
    if (command.type === 'what-can-i-say') {
      setHelpOpen(true);
      announce('Commands you can say');
      return;
    }
    if (command.type === 'where-am-i') {
      const steps = recordRef.current?.eln?.steps ?? [];
      const place = benchRef.current && steps.length
        ? `${sectionRef.current}, step ${stepRef.current + 1} of ${steps.length}`
        : sectionRef.current;
      announce(place);
      flash(place);
      setChip(place);
    }
  }

  async function ingest(raw: string) {
    const text = raw.trim();
    if (!text) return;
    const armed = requireStart();
    gateRef.current = { ...gateRef.current, requireStart: armed };
    const decision = receiveUtterance(gateRef.current, text, localStorage.getItem('voice-commands') !== '0');
    gateRef.current = decision.gate;
    writingRef.current = decision.gate.writing;
    setWriting(decision.gate.writing);
    if (!armed) {
      const current = recordRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      const heard = interpretHeard(current, {
        rawText: text,
        vocabulary: vocabRef.current,
        startedAt: now,
        endedAt: now,
        confidence: null,
        audioUri: null,
        audioStartMs: null,
        audioEndMs: null,
        createdBy: 'speech',
      }, { next: createId }, {
        commandsEnabled: localStorage.getItem('voice-commands') !== '0',
        benchStep: benchRef.current ? stepNumber() : null,
        paused: pausedRef.current,
        captionOnly: document.activeElement?.id === 'photo-caption',
      });
      if (heard.command) await runCommand(heard.command);
      recordRef.current = heard.record;
      setSaved(heard.record);
      await trackedSave(() => db.saveSession(heard.record));
      setLines(feedLines(heard.record));
      setHasContent(entryHasContent(heard.record));
      setTimers(heard.record.timers);
      return;
    }
    if (decision.command) await runCommand(decision.command);
    if (decision.paragraph) await saveParagraph(decision.paragraph);
  }

  ingestRef.current = ingest;

  async function consume(keep: boolean) {
    if (clipLock.current) return;
    clipLock.current = true;
    try {
      const taken = recorderRef.current.takeSamples();
      if (requireStart()) {
        if (!keep) {
          listeningRef.current = false;
          setListening(false);
          await recorderRef.current.stop();
        }
        if (taken.samples.length >= taken.sampleRate * 0.25) {
          const audio = resampleFloat32(taken.samples, taken.sampleRate, 16_000);
          const chosen = speechModelById(await db.getSetting('whisperModel'));
          const readyKey = chosen.id === 'tiny' ? 'whisperReady' : `whisperReady:${chosen.id}`;
          const ready = (await db.getSetting(readyKey)) === '1';
          if (!ready) setStatus('Download a speech model in Settings to turn speech into text.');
          else {
            const speech = await transcribeSamples(audio, buildAsrPrompt(vocabRef.current), chosen.id);
            const text = speech.segments.map((segment) => segment.text).join(' ').trim();
            if (text) await ingest(text);
          }
        }
        return;
      }
      if (!keep) {
        listeningRef.current = false;
        setListening(false);
        await recorderRef.current.stop();
      }
      const current = recordRef.current;
      if (!current || taken.samples.length < taken.sampleRate * 0.25) {
        if (!keep) setStatus('Ready');
        return;
      }
      const audio = resampleFloat32(taken.samples, taken.sampleRate, 16_000);
      const clipId = createId();
      await db.putBlob('audio', clipId, encodeWav(floatToPcm16(audio), 16_000));
      const prompt = buildAsrPrompt(vocabRef.current);
      const chosen = speechModelById(await db.getSetting('whisperModel'));
      const readyKey = chosen.id === 'tiny' ? 'whisperReady' : `whisperReady:${chosen.id}`;
      const ready = (await db.getSetting(readyKey)) === '1';
      setStatus(ready ? 'Turning speech into text on this phone' : 'Audio saved. Download a speech model in Settings to turn it into text.');
      const endedAt = new Date().toISOString();
      const startedAt = new Date(Date.now() - Math.round((audio.length / 16_000) * 1000)).toISOString();
      const result = await transcribeClip({
        record: current,
        wavBytes: new Uint8Array(),
        vocabulary: vocabRef.current,
        startedAt,
        endedAt,
        audioUri: `idb:audio:${clipId}`,
        prompt,
        ids: { next: createId },
        engine: {
          transcribeWav: () => {
            if (!ready) throw new Error('Download a speech model in Settings first. The audio is saved on this phone.');
            return transcribeSamples(audio, prompt, chosen.id);
          },
        },
      });
      await applyHeard(current, result.record, result.notice ?? '', endedAt, startedAt);
    } finally {
      clipLock.current = false;
    }
  }

  async function applyHeard(before: SessionRecord, after: SessionRecord, notice: string, endedAt: string, startedAt: string) {
    const fresh = after.utterances.filter((item) => !before.utterances.some((prior) => prior.id === item.id));
    let next = after;
    for (const utterance of fresh) next = deleteUtterance(next, utterance.id, endedAt);
    let chipText: string | null = null;
    for (const utterance of fresh) {
      const captionOnly = document.activeElement?.id === 'photo-caption';
      const heard = interpretHeard(next, {
        rawText: utterance.rawText,
        vocabulary: vocabRef.current,
        startedAt: utterance.startedAt || startedAt,
        endedAt: utterance.endedAt || endedAt,
        confidence: utterance.confidence,
        audioUri: utterance.audioUri,
        audioStartMs: utterance.audioStartMs,
        audioEndMs: utterance.audioEndMs,
        createdBy: 'speech',
      }, { next: createId }, {
        commandsEnabled: localStorage.getItem('voice-commands') !== '0',
        benchStep: benchRef.current ? stepNumber() : null,
        paused: pausedRef.current,
        captionOnly,
      });
      if (captionOnly && !heard.command) {
        const text = heard.correctedText.trim();
        if (text) {
          setCaption(text);
          chipText = 'Caption saved';
          const latest = next.photos[next.photos.length - 1];
          if (latest && !latest.caption && next.status !== 'signed') next = editPhotoCaption(next, latest.id, text, endedAt);
        }
        continue;
      }
      next = heard.record;
      if (heard.command?.type === 'go-section') await choose(heard.command.section);
      if (heard.command?.type === 'next-step') chipText = moveStep(1) ?? heard.chip;
      if (heard.command?.type === 'previous-step') chipText = moveStep(-1) ?? heard.chip;
      if (heard.command?.type === 'pause') {
        pausedRef.current = true;
        setPaused(true);
      }
      if (heard.command?.type === 'resume') {
        pausedRef.current = false;
        setPaused(false);
      }
      if (heard.command?.type === 'stop-recording') {
        pausedRef.current = false;
        setPaused(false);
        await recorderRef.current.stop();
        publish(reduceVoice('recording', 'stop-listening'));
        continue;
      }
      if (!chipText && heard.chip && heard.chip !== 'Stopped') chipText = heard.chip;
    }
    recordRef.current = next;
    setSaved(next);
    await trackedSave(() => db.saveSession(next));
    setLines(feedLines(next));
    setHasContent(entryHasContent(next));
    setTimers(next.timers ?? []);
    if (chipText) {
      setChip(chipText);
      const said = chipText.startsWith('Go to ') ? `Moved to ${chipText.slice('Go to '.length)}` : chipText.startsWith('Step ') ? `Step changed. ${chipText}` : chipText === 'Paused' ? 'Recording paused' : chipText === 'Resumed' ? 'Recording resumed' : chipText === 'Stopped' ? 'Recording stopped' : chipText;
      if (chipText === 'Stopped') {
        cue('stop');
        announce(said);
      }
      else if (chipText !== 'Paused' && chipText !== 'Resumed') {
        cue('command');
        flash(said);
      } else announce(said);
      window.setTimeout(() => setChip((current) => (current === chipText ? null : current)), 2800);
    }
    if (!chipText) setStatus(voiceIndicator(phaseRef.current));
  }

  function stepNumber(): string | null {
    const steps = recordRef.current?.eln?.steps ?? [];
    return steps[stepRef.current]?.number ?? null;
  }

  function moveStep(delta: number): string | null {
    const steps = recordRef.current?.eln?.steps ?? [];
    const total = steps.length;
    if (!total) return null;
    if (delta > 0 && stepRef.current >= total - 1) {
      benchRef.current = false;
      setBench(false);
      return 'Steps complete';
    }
    const next = Math.min(total - 1, Math.max(0, stepRef.current + delta));
    stepRef.current = next;
    setStepIndex(next);
    const step = steps[next];
    return step ? `Step ${next + 1} of ${total}` : null;
  }

  async function saveTitle(nextTitle: string) {
    const current = recordRef.current;
    if (!current) return;
    const chosen = nextTitle.trim() || defaultExperimentTitle(templateName);
    const updated = renameSession(current, chosen, new Date().toISOString());
    recordRef.current = updated;
    setTitle(updated.title);
    setEditingTitle(false);
    await trackedSave(() => db.saveSession(updated));
  }

  useEffect(() => {
    if (!bench && !listening) return;
    let cancelled = false;
    let active: { release: () => Promise<void> } | null = null;
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (!wakeLock) {
      setWake('off');
      return;
    }
    const request = () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      void wakeLock.request('screen').then((lock) => {
        if (cancelled) void lock.release();
        else {
          active = lock;
          setWake('on');
        }
      }).catch(() => setWake('off'));
    };
    request();
    const onVisible = () => {
      if (document.visibilityState === 'visible') request();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void active?.release();
    };
  }, [bench, listening]);

  useEffect(() => {
    const onHeard = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      if (!text) return;
      if (requireStart()) {
        void ingestRef.current(text);
        return;
      }
      const current = recordRef.current;
      if (!current) return;
      const now = new Date().toISOString();
      const heard = interpretHeard(current, {
        rawText: text,
        vocabulary: vocabRef.current,
        startedAt: now,
        endedAt: now,
        confidence: null,
        audioUri: null,
        audioStartMs: null,
        audioEndMs: null,
        createdBy: 'speech',
      }, { next: createId }, {
        commandsEnabled: localStorage.getItem('voice-commands') !== '0',
        benchStep: benchRef.current ? stepNumber() : null,
        paused: pausedRef.current,
        captionOnly: document.activeElement?.id === 'photo-caption',
      });
      let next = heard.record;
      if (heard.command?.type === 'pause') {
        pausedRef.current = true;
        setPaused(true);
      }
      if (heard.command?.type === 'resume') {
        pausedRef.current = false;
        setPaused(false);
      }
      if (!heard.command && document.activeElement?.id === 'photo-caption' && heard.correctedText.trim()) {
        const text = heard.correctedText.trim();
        setCaption(text);
        const latest = next.photos[next.photos.length - 1];
        if (latest && !latest.caption && next.status !== 'signed') next = editPhotoCaption(next, latest.id, text, now);
      }
      recordRef.current = next;
      setSaved(next);
      void trackedSave(() => db.saveSession(next));
      setTimers(next.timers ?? []);
      setLines(feedLines(next));
      setHasContent(entryHasContent(next));
      if (heard.command?.type === 'go-section') void choose(heard.command.section);
      const moved = heard.command?.type === 'next-step' ? moveStep(1) : heard.command?.type === 'previous-step' ? moveStep(-1) : null;
      if (moved || heard.chip) setChip(moved ?? heard.chip);
    };
    window.addEventListener('voice-app-heard', onHeard);
    return () => window.removeEventListener('voice-app-heard', onHeard);
  }, [db]);

  async function onFile(file: File | undefined) {
    const current = recordRef.current;
    if (!current || !file) return;
    try {
      const stored = await storeAttachment(db, current, file, section);
      recordRef.current = stored.record;
      setSaved(stored.record);
      await trackedSave(() => db.saveSession(stored.record));
      setHasContent(true);
      setChip('File attached');
      setStatus(stored.warning ?? `${file.name} saved on this phone`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not attach that file.');
    }
  }

  async function removePhoto(id: string) {
    const current = recordRef.current;
    if (!current || current.status === 'signed') return;
    const next = { ...current, photos: current.photos.filter((photo) => photo.id !== id) };
    recordRef.current = next;
    setSaved(next);
    await trackedSave(() => db.saveSession(next));
    offerUndo('Photo removed', async () => {
      recordRef.current = current;
      setSaved(current);
      await trackedSave(() => db.saveSession(current));
    });
  }

  async function removeFile(id: string) {
    const current = recordRef.current;
    if (!current || current.status === 'signed') return;
    const next = { ...current, attachments: (current.attachments ?? []).filter((file) => file.id !== id) };
    recordRef.current = next;
    setSaved(next);
    await trackedSave(() => db.saveSession(next));
    offerUndo('File removed', async () => {
      recordRef.current = current;
      setSaved(current);
      await trackedSave(() => db.saveSession(current));
    });
  }

  async function onPhoto(file: File | undefined) {
    const current = recordRef.current;
    if (!current || !file) return;
    const next = await attachPhoto(db, current, file, section, caption);
    recordRef.current = next;
    setSaved(next);
    await trackedSave(() => db.saveSession(next));
    setHasContent(entryHasContent(next));
    setCaption('');
    setChip('Photo saved');
  }

  useEffect(() => {
    if (!timers.some((timer) => timer.status === 'running')) return;
    const tick = window.setInterval(() => {
      const clock = Date.now();
      setNowMs(clock);
      const current = recordRef.current;
      if (!current) return;
      const next = reconcileTimers(current, new Date(clock).toISOString());
      if (next === current) return;
      recordRef.current = next;
      setSaved(next);
      setTimers(next.timers);
      const ended = next.timers.some((timer, index) => timer.status === 'completed' && current.timers[index]?.status === 'running');
      if (ended) {
        setChip('Timer ended');
        cue('timer');
        flash('Timer done');
      }
      void trackedSave(() => db.saveSession(next));
    }, 1000);
    return () => window.clearInterval(tick);
  }, [db, timers]);

  function toggle() {
    if (writingRef.current) void closeGate();
    else void startWriting();
  }

  function toggleListen() {
    if (listeningRef.current) void stopListening();
    else {
      writingRef.current = !requireStart();
      setWriting(writingRef.current);
      void begin();
    }
  }

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && listeningRef.current) void interrupt();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  useEffect(() => {
    return () => {
      if (listeningRef.current) {
        listeningRef.current = false;
        setListening(false);
        void recorderRef.current.stop();
      }
    };
    // Bind once. Later taps use toggleRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  sectionRef.current = section;
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const chrome = recordingChrome({ listening: writing, bench });
  const phaseLabel = voiceIndicator(phase);
  const phaseClass = phase === 'paused-needs-tap' ? 'interrupted' : phase;

  return (
    <main className={writing ? 'page record-page is-recording' : 'page record-page'} id="record-screen">
      <header className="page-head tight">
        {chrome.showTools ? (
          <button type="button" className="text-btn" onClick={() => { if (listeningRef.current) void finish(); go({ name: 'home' }); }}>‹ Notebook</button>
        ) : null}
        <p className={`listen-state ${phaseClass}`} role="status">
          <i aria-hidden="true" />
          <span>{phaseLabel}</span>
        </p>
        <h1>
          {editingTitle && chrome.showTools ? (
            <input
              className="title-input"
              aria-label="Experiment title"
              value={title}
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => void saveTitle(title)}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            />
          ) : chrome.showTools ? (
            <button type="button" className="title-tap" onClick={() => setEditingTitle(true)}>{title || 'Untitled entry'}</button>
          ) : (
            <span className="title-tap">{title || 'Untitled entry'}</span>
          )}
        </h1>
        {chrome.showTools ? <p className="subhead">{subtitle(entryId, templateName, title)}</p> : null}
      </header>
      <p className="timer" role="timer" aria-label={writing ? `Recording time ${clock}` : 'Recording time'}>{writing ? clock : '00:00'}</p>
      <button type="button" className="text-btn" onClick={() => setHelpOpen(true)}>What can I say</button>
      {chrome.showTools ? (
        <div className={listening ? 'wave live' : 'wave'} aria-hidden="true">
          {levels.map((height, index) => <span key={index} style={listening ? { height } : undefined} />)}
        </div>
      ) : null}
      {chip ? <p className="command-chip" id="command-chip" role="status">{chip}</p> : null}
      {paused ? <p className="meta">Paused. Say resume to continue, or stop recording to finish.</p> : null}
      {chrome.showTimers ? timers.filter((timer) => timer.status === 'running').map((timer) => (
        <p key={timer.id} className="timer-chip" id="minute-timer" role="timer">{timerReadout(timer, nowMs)}</p>
      )) : null}
      {chrome.showStep ? (
        <p className="current-step" id="recording-step">
          <span>Step {protocolSteps.length ? `${stepIndex + 1} of ${protocolSteps.length}` : ''}</span>
          {protocolSteps[stepIndex]?.text || 'This entry has no protocol steps.'}
        </p>
      ) : null}
      {chrome.showSectionPicker ? (
        <>
          <p className="chip-label">Section</p>
          <div className="chips scroll" role="toolbar" aria-label="Section">
            {SECTIONS.map((name) => (
              <button key={name} type="button" className={section === name ? 'chip on' : 'chip'} aria-pressed={section === name} onClick={() => void choose(name)}>
                {LABELS[name]}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {chrome.showAutosave ? <AutosaveNote /> : null}
      {chrome.showTools ? <p className="meta">{status}</p> : null}
      {chrome.showTranscript ? (
        <section className="feed" aria-label="Live transcript">
          <h2>Live transcript</h2>
          {lines.length === 0 ? <p className="feed-target">Your words will land here.</p> : null}
          {lines.map((line) => (
            <p key={line.id} className={`feed-line ${line.section}`}>
              <span>{LABELS[line.section as ElnSectionId] || line.section}</span>
              {line.text}
            </p>
          ))}
        </section>
      ) : null}
      {chrome.showTools ? (
        <>
          <PhotoFigures photos={photos} section={section} onRemove={(id) => void removePhoto(id)} />
          {(saved?.attachments ?? []).filter((file) => !file.addendum).map((file) => (
            <p key={file.id} className="meta">{file.name}
              <button type="button" className="text-btn" onClick={() => void removeFile(file.id)}>Remove {file.name}</button>
            </p>
          ))}
          <div className="row">
            <label className="btn quiet file">Camera or library
              <input id="entry-photo" type="file" accept="image/*" onChange={(event) => { void onPhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            </label>
            <label className="btn quiet file">Attach file
              <input id="entry-file" type="file" onChange={(event) => { void onFile(event.target.files?.[0]); event.currentTarget.value = ''; }} />
            </label>
            <button type="button" id="bench-toggle" className="btn quiet" onClick={() => { const next = !bench; benchRef.current = next; setBench(next); }}>Bench mode</button>
          </div>
          <label className="field"><span>Photo caption</span>
            <input id="photo-caption" type="text" value={caption} placeholder="Type a caption, or tap here and speak" onChange={(event) => setCaption(event.target.value)} />
          </label>
        </>
      ) : null}
      {bench ? (
        <section className="bench-screen" id="bench-mode">
          <p className={`listen-state ${phaseClass}`} role="status"><i aria-hidden="true" /><span>{phaseLabel}</span></p>
          <p className="eyebrow">Bench mode {wake === 'on' ? '· screen awake' : wake === 'off' ? '· screen may sleep' : ''}</p>
          <p className="bench-progress">{protocolSteps.length ? `${stepIndex + 1} of ${protocolSteps.length}` : 'No steps'}</p>
          {chip ? <p className="command-chip" role="status">{chip}</p> : null}
          {timers.filter((timer) => timer.status === 'running').map((timer) => (
            <p key={timer.id} className="timer-chip">{timerReadout(timer, nowMs)}</p>
          ))}
          <h2>{protocolSteps[stepIndex]?.text || 'This entry has no protocol steps.'}</h2>
          {chrome.showTools ? <p className="meta">{protocolSteps[stepIndex] ? `Step ${protocolSteps[stepIndex].number}. Speech in this step is saved as an adjustment.` : 'Open a template entry to walk its steps.'}</p> : null}
          {chrome.showTools ? (
            <>
              <div className="row bench-actions">
                <button type="button" className="btn quiet" onClick={() => { const label = moveStep(-1); if (label) { setChip(label); announce(`Step changed. ${label}`); } }}>Previous</button>
                <button type="button" className="btn primary" onClick={() => { const label = moveStep(1); if (label) { setChip(label); announce(`Step changed. ${label}`); } }}>Done</button>
              </div>
              <button type="button" className="text-btn" onClick={() => { benchRef.current = false; setBench(false); }}>Leave bench mode</button>
            </>
          ) : null}
        </section>
      ) : null}
      <input id="entry-photo-voice" className="sr" type="file" accept="image/*" aria-label="Photo" onChange={(event) => { void onPhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
      <div className={writing ? 'record-dock recording' : 'record-dock'}>
        <button type="button" id="listen-toggle" className={listening ? 'btn quiet' : 'btn primary'} onClick={toggleListen}>
          {phase === 'paused-needs-tap' ? 'Resume' : listening ? 'Stop listening' : 'Listen'}
        </button>
        {chrome.showRecord ? (
          <button type="button" id="record-toggle" className={writing ? 'record-go stop' : 'record-go'} aria-label={writing ? 'Stop' : 'Record'} onClick={toggle}>
            {writing ? <span className="tab-record-square" /> : <span className="tab-record-dot" />}
          </button>
        ) : null}
        {chrome.showSign ? (
          <button type="button" id="record-sign" className="btn primary" disabled={!hasContent} onClick={() => { if (sessionId) go({ name: 'review', id: sessionId }); }}>Sign</button>
        ) : null}
      </div>
      {helpOpen ? (
        <div className="sheet-backdrop" onClick={() => setHelpOpen(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="command-sheet-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="command-sheet-title">What you can say</h2>
            <ul className="command-list">
              {VOICE_COMMAND_HELP.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <button type="button" className="btn quiet" onClick={() => setHelpOpen(false)}>Close</button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function timerReadout(timer: TimerEvent, now: number): string {
  const end = Date.parse(timer.startedAt) + timer.durationMs;
  const left = Math.min(timer.durationMs, Math.max(0, end - now));
  const totalSeconds = Math.ceil(left / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${timer.label} · ${minutes}:${String(seconds).padStart(2, '0')}`;
}

function displayTitle(stored: string, templateName: string): string {
  const trimmed = stored.trim();
  if (!trimmed || trimmed === templateName.trim()) return defaultExperimentTitle(templateName);
  return trimmed;
}

function subtitle(entryId: string, templateName: string, title: string): string {
  const line = `${entryId || 'Note'} · ${templateName || 'Note'}`;
  if (line.trim() === title.trim()) return entryId || 'Note';
  return line;
}

function entryHasContent(record: SessionRecord): boolean {
  if (record.photos.length > 0) return true;
  if (record.utterances.some((item) => (item.authoredText || item.rawText).trim())) return true;
  if (record.eln && (record.eln.blocks.length > 0 || record.eln.deviations.length > 0)) return true;
  return false;
}

function feedLines(record: SessionRecord): Array<{ id: string; section: string; text: string }> {
  if (record.eln) {
    const blocks = record.eln.blocks.map((block) => ({ id: block.id, section: block.section, text: block.text }));
    const adjustments = record.eln.deviations.map((item) => ({
      id: item.id,
      section: 'procedure',
      text: item.text,
    }));
    return [...blocks, ...adjustments];
  }
  return record.utterances.map((utterance) => ({
    id: utterance.id,
    section: utterance.section,
    text: utterance.authoredText || utterance.rawText,
  }));
}
