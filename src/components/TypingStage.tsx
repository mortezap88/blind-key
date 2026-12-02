import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { parseDrillSteps } from '../engine/drillTokens';
import { playKeyClickSound } from '../utils/soundEffects';
import type {
  DrillPrompt,
  DrillSettings,
  KeystrokeEvent,
} from '../types/typing';

export interface CompletedDrillSummary {
  wpm: number;
  rawWpm: number;
  accuracy: number;
  durationMs: number;
  errorCount: number;
  stumbledKeys: string[];
  stumbledTransitions: string[];
}

interface TypingStageProps {
  prompt: DrillPrompt;
  settings: DrillSettings;
  isGeneratingAi: boolean;
  aiError: string | null;
  hasActiveTargetOverride: boolean;
  isCustomDrill: boolean;
  batchIndex: number;
  batchTotal: number;
  onClearTargetOverride: () => void;
  onSwitchToAdaptive: () => void;
  onAdvanceDrill: () => void;
  onReplanCurriculum: () => void;
  onKeystroke: (event: KeystrokeEvent) => void;
  onControlKey: (controlKey: string, correct: boolean, latencyMs: number) => void;
  onCompleteDrill: (
    events: KeystrokeEvent[],
    durationMs: number,
    stepCount: number,
  ) => CompletedDrillSummary;
}

const CODE_TO_CONTROL_NAME: Record<string, string> = {
  Backspace: 'BACKSPACE',
  Delete: 'DELETE',
  AltLeft: 'ALT_L',
  AltRight: 'ALT_R',
  ControlLeft: 'CTRL_L',
  ControlRight: 'CTRL_R',
  ShiftLeft: 'SHIFT_L',
  ShiftRight: 'SHIFT_R',
  MetaLeft: 'WIN',
  MetaRight: 'WIN',
  CapsLock: 'CAPS',
  Escape: 'ESC',
  Tab: 'TAB',
  Insert: 'PRT_SC',
  PrintScreen: 'PRT_SC',
  NumLock: 'NUM_LOCK',
  ArrowUp: 'ARROW_UP',
  ArrowDown: 'ARROW_DOWN',
  ArrowLeft: 'ARROW_LEFT',
  ArrowRight: 'ARROW_RIGHT',
  F1: 'F1',
  F2: 'F2',
  F3: 'F3',
  F4: 'F4',
  F5: 'F5',
  F6: 'F6',
  F7: 'F7',
  F8: 'F8',
  F9: 'F9',
  F10: 'F10',
  F11: 'F11',
  F12: 'F12',
};

const NUMPAD_CODE_MAP: Record<string, string> = {
  Numpad0: 'NP_0',
  Numpad1: 'NP_1',
  Numpad2: 'NP_2',
  Numpad3: 'NP_3',
  Numpad4: 'NP_4',
  Numpad5: 'NP_5',
  Numpad6: 'NP_6',
  Numpad7: 'NP_7',
  Numpad8: 'NP_8',
  Numpad9: 'NP_9',
  NumpadDecimal: 'NP_DOT',
  NumpadEnter: 'NP_ENTER',
  NumpadAdd: 'NP_ADD',
  NumpadSubtract: 'NP_SUB',
  NumpadMultiply: 'NP_MUL',
  NumpadDivide: 'NP_DIV',
};

export function TypingStage({
  prompt,
  settings,
  isGeneratingAi,
  aiError,
  hasActiveTargetOverride,
  isCustomDrill,
  batchIndex,
  batchTotal,
  onClearTargetOverride,
  onSwitchToAdaptive,
  onAdvanceDrill,
  onReplanCurriculum,
  onKeystroke,
  onControlKey,
  onCompleteDrill,
}: TypingStageProps) {
  const [cursorIndex, setCursorIndex] = useState(0);
  const [flowErrors, setFlowErrors] = useState<Record<number, boolean>>({});
  const [hasCurrentMistake, setHasCurrentMistake] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [stageFocused, setStageFocused] = useState(true);

  const eventsRef = useRef<KeystrokeEvent[]>([]);
  const startTimeRef = useRef<number | null>(null);
  const lastKeyTimeRef = useRef<number | null>(null);
  const cursorIndexRef = useRef(0);
  const startedRef = useRef(false);
  const completedRef = useRef(false);
  const hiddenInputRef = useRef<HTMLInputElement | null>(null);

  const steps = useMemo(() => parseDrillSteps(prompt.text), [prompt.text]);
  const promptHasTabStep = useMemo(
    () => steps.some((s) => s.expectedKey === 'TAB'),
    [steps],
  );
  const promptHasEscStep = useMemo(
    () => steps.some((s) => s.expectedKey === 'ESC'),
    [steps],
  );

  useEffect(() => {
    setCursorIndex(0);
    cursorIndexRef.current = 0;
    setFlowErrors({});
    setHasCurrentMistake(false);
    setHasStarted(false);
    startedRef.current = false;
    completedRef.current = false;
    eventsRef.current = [];
    startTimeRef.current = null;
    lastKeyTimeRef.current = null;
    hiddenInputRef.current?.focus({ preventScroll: true });
  }, [prompt.id]);

  const handleStartDrill = () => {
    if (startedRef.current || completedRef.current || isGeneratingAi) return;
    const now = Date.now();
    startedRef.current = true;
    startTimeRef.current = now;
    lastKeyTimeRef.current = now;
    setHasStarted(true);
    hiddenInputRef.current?.focus({ preventScroll: true });
  };

  const handleRestartCurrentDrill = () => {
    setCursorIndex(0);
    cursorIndexRef.current = 0;
    setFlowErrors({});
    setHasCurrentMistake(false);
    setHasStarted(false);
    startedRef.current = false;
    completedRef.current = false;
    eventsRef.current = [];
    startTimeRef.current = null;
    lastKeyTimeRef.current = null;
    hiddenInputRef.current?.focus({ preventScroll: true });
  };

  const processStepInput = (actualKey: string) => {
    if (!startedRef.current || completedRef.current || isGeneratingAi) return;
    const idx = cursorIndexRef.current;
    if (idx >= steps.length) return;

    const now = Date.now();
    if (startTimeRef.current === null) {
      startTimeRef.current = now;
    }
    const latencyMs =
      lastKeyTimeRef.current !== null ? now - lastKeyTimeRef.current : 0;
    lastKeyTimeRef.current = now;

    const expected = steps[idx].expectedKey;
    const prevExpected = idx > 0 ? steps[idx - 1].expectedKey : null;
    const isCorrect = actualKey === expected;

    const event: KeystrokeEvent = {
      expected,
      actual: actualKey,
      prevExpected,
      correct: isCorrect,
      latencyMs,
      timestamp: now,
    };

    eventsRef.current.push(event);
    onKeystroke(event);

    if (settings.soundEnabled) {
      playKeyClickSound(isCorrect);
    }

    if (isCorrect) {
      setHasCurrentMistake(false);
      const nextIdx = idx + 1;
      cursorIndexRef.current = nextIdx;
      setCursorIndex(nextIdx);

      if (nextIdx >= steps.length) {
        completedRef.current = true;
        const durationMs = Math.max(500, now - startTimeRef.current);
        onCompleteDrill(eventsRef.current, durationMs, steps.length);
      }
    } else {
      setHasCurrentMistake(true);

      if (settings.errorMode === 'flow') {
        setFlowErrors((prev) => ({ ...prev, [idx]: true }));
        const nextIdx = idx + 1;
        cursorIndexRef.current = nextIdx;
        setCursorIndex(nextIdx);

        if (nextIdx >= steps.length) {
          completedRef.current = true;
          const durationMs = Math.max(500, now - startTimeRef.current);
          onCompleteDrill(eventsRef.current, durationMs, steps.length);
        }
      }
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isOutsideInteractive =
        activeEl &&
        activeEl !== document.body &&
        activeEl !== hiddenInputRef.current &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT');
      if (isOutsideInteractive) return;

      if (completedRef.current) {
        return;
      }

      if (!startedRef.current) {
        if (isGeneratingAi) return;
        if (
          (e.code === 'Space' || e.key === ' ') &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.repeat
        ) {
          e.preventDefault();
          handleStartDrill();
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          onAdvanceDrill();
        }
        return;
      }

      const now = Date.now();
      const latencyMs =
        lastKeyTimeRef.current !== null ? now - lastKeyTimeRef.current : 0;

      const currentStep = steps[cursorIndexRef.current];
      const ctrlName = CODE_TO_CONTROL_NAME[e.code];
      const npName = NUMPAD_CODE_MAP[e.code];
      const isDirectSpecialTarget = Boolean(
        !completedRef.current &&
          !isGeneratingAi &&
          currentStep?.isSpecialToken &&
          ctrlName === currentStep.expectedKey,
      );

      // Record passive background modifier/control/numpad presses unless already counted as an explicit step
      if (!e.repeat && !isDirectSpecialTarget) {
        if (ctrlName) {
          if (e.code === 'Backspace' || e.code === 'Delete') {
            if (!currentStep?.isSpecialToken) {
              onControlKey(ctrlName, settings.errorMode === 'flow', latencyMs);
            }
          } else if (
            currentStep !== undefined ||
            e.code === 'Tab' ||
            e.code === 'Escape'
          ) {
            onControlKey(ctrlName, true, latencyMs);
          }
        } else if (npName) {
          const isMatch =
            e.code === 'NumpadEnter'
              ? currentStep?.expectedKey === '\n'
              : e.key.length === 1 && e.key === currentStep?.expectedKey;
          onControlKey(npName, isMatch, latencyMs);
        }
      }

      // If the active prompt step specifically expects a special keyboard button (Tab, Caps Lock, Esc, Delete, Backspace, Arrows, Ctrl, Alt, F1-F12)
      if (currentStep?.isSpecialToken) {
        if (ctrlName) {
          // Ignore pure Shift pre-presses unless Shift itself is the target
          if (ctrlName === 'SHIFT_L' || ctrlName === 'SHIFT_R') return;
          e.preventDefault();
          processStepInput(ctrlName);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          processStepInput('ENTER');
          return;
        }
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          processStepInput(e.key);
          return;
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Enter') {
        if (currentStep?.expectedKey === '\n') {
          e.preventDefault();
          processStepInput('\n');
        }
        return;
      }

      if (e.key === 'Backspace') {
        if (settings.errorMode === 'flow' && cursorIndexRef.current > 0) {
          e.preventDefault();
          const prevIdx = cursorIndexRef.current - 1;
          cursorIndexRef.current = prevIdx;
          setCursorIndex(prevIdx);
          setFlowErrors((prev) => {
            const copy = { ...prev };
            delete copy[prevIdx];
            return copy;
          });
          setHasCurrentMistake(false);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (promptHasEscStep) {
          e.preventDefault();
          processStepInput('ESC');
        } else {
          e.preventDefault();
          handleRestartCurrentDrill();
        }
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        if (promptHasTabStep) {
          processStepInput('TAB');
        } else {
          onAdvanceDrill();
        }
        return;
      }

      if (e.key.length === 1) {
        e.preventDefault();
        processStepInput(e.key);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  return (
    <section
      aria-label="Blind touch-typing workspace"
      className="max-w-4xl mx-auto px-6 py-12 md:py-20"
    >
      {aiError ? (
        <div
          role="status"
          className="mb-6 px-4 py-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-4"
        >
          <span>{aiError}</span>
          <button
            type="button"
            onClick={onSwitchToAdaptive}
            className="underline font-medium whitespace-nowrap cursor-pointer"
          >
            Use local adaptive
          </button>
        </div>
      ) : null}

      {/* Pure Blind Typing Canvas — NO keyboard and NO live telemetry/facts shown here */}
      <div
        role="region"
        aria-label="Typing prompt stage"
        data-testid="typing-stage"
        onClick={() => hiddenInputRef.current?.focus({ preventScroll: true })}
        className={`relative rounded-xl border bg-white dark:bg-[#17191c] px-7 py-10 md:px-12 md:py-14 transition-colors cursor-text ${
          stageFocused
            ? 'border-neutral-300 dark:border-neutral-700'
            : 'border-neutral-200 dark:border-neutral-800 opacity-90'
        }`}
      >
        <input
          ref={hiddenInputRef}
          type="text"
          aria-label="Blind typing capture input"
          value=""
          onChange={(e) => {
            if (!startedRef.current) {
              e.target.value = '';
              return;
            }
            const val = e.target.value;
            e.target.value = '';
            if (val) {
              for (const ch of val) {
                processStepInput(ch);
              }
            }
          }}
          onFocus={() => setStageFocused(true)}
          onBlur={() => setStageFocused(false)}
          className="sr-only"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />

        {isGeneratingAi ? (
          <div className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Thinking hard and crafting your next 10-drill sequence...
          </div>
        ) : (
          <div className="relative">
            <div
              data-testid="prompt-characters"
              className={`font-mono-typing text-xl md:text-2xl leading-relaxed tracking-wide select-none break-words transition-opacity ${
                !hasStarted ? 'opacity-25 blur-[2px]' : 'opacity-100'
              }`}
            >
              {steps.map((step, i) => {
                const isTyped = hasStarted && i < cursorIndex;
                const isCurrent = hasStarted && i === cursorIndex;
                const isFlowErr = Boolean(flowErrors[i]);
                const isCurrentMistake = isCurrent && hasCurrentMistake;

                let charClass = 'text-neutral-400 dark:text-neutral-500';
                if (isTyped) {
                  charClass = isFlowErr
                    ? 'text-red-600 dark:text-red-400 bg-red-500/10 rounded-xs'
                    : 'text-emerald-700 dark:text-emerald-400';
                } else if (isCurrent) {
                  charClass = isCurrentMistake
                    ? 'text-red-700 dark:text-red-300 bg-red-500/15 border-b-2 border-red-600 dark:border-red-400 rounded-xs'
                    : 'text-neutral-950 dark:text-white bg-blue-600/12 dark:bg-blue-400/20 border-b-2 border-blue-700 dark:border-blue-400 rounded-xs';
                }

                if (step.expectedKey === '\n') {
                  return (
                    <span key={i}>
                      <span className={`${charClass} px-0.5 text-base`}>↵</span>
                      <br />
                    </span>
                  );
                }

                if (step.isSpecialToken) {
                  let tokenStyle =
                    'border-neutral-300 dark:border-neutral-700 bg-neutral-100/80 dark:bg-neutral-800/70 text-neutral-700 dark:text-neutral-300';
                  if (isTyped) {
                    tokenStyle = isFlowErr
                      ? 'border-red-400 dark:border-red-700 bg-red-500/10 text-red-700 dark:text-red-300'
                      : 'border-emerald-400 dark:border-emerald-700 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
                  } else if (isCurrent) {
                    tokenStyle = isCurrentMistake
                      ? 'border-red-600 dark:border-red-400 bg-red-500/15 text-red-700 dark:text-red-200 ring-1 ring-red-500/50'
                      : 'border-blue-700 dark:border-blue-400 bg-blue-600/15 dark:bg-blue-400/20 text-blue-900 dark:text-blue-100 ring-1 ring-blue-600/40';
                  }
                  return (
                    <span
                      key={i}
                      data-testid={`special-step-${step.expectedKey}`}
                      className={`inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded border text-sm font-semibold align-baseline ${tokenStyle}`}
                    >
                      {step.display}
                    </span>
                  );
                }

                return (
                  <span key={i} className={charClass}>
                    {step.display === ' ' && isCurrent ? '\u00A0' : step.display}
                  </span>
                );
              })}
            </div>

            {!hasStarted ? (
              <div
                data-testid="start-drill-overlay"
                className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#f8f8f6]/35 dark:bg-[#111214]/35 rounded-lg px-4 text-center"
              >
                <button
                  type="button"
                  data-testid="start-drill-button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.currentTarget.blur();
                    handleStartDrill();
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-medium shadow-sm transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Start Drill</span>
                </button>
                <span className="text-xs text-neutral-600 dark:text-neutral-300">
                  Hit{' '}
                  <kbd className="px-1.5 py-0.5 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono-typing text-[11px]">
                    Space
                  </kbd>{' '}
                  or click Start to measure key delays
                </span>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Minimal session actions only */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-500 dark:text-neutral-400">
        <div className="flex items-center gap-3">
          <span
            data-testid="curriculum-batch-counter"
            className="font-mono-typing text-neutral-600 dark:text-neutral-300"
          >
            {isCustomDrill
              ? 'Custom Drill'
              : `${Math.max(0, batchTotal - 1 - batchIndex)} more available of this pack`}
          </span>

          {hasActiveTargetOverride ? (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onClearTargetOverride();
              }}
              className="underline hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer whitespace-nowrap"
            >
              Clear target filter
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {!isCustomDrill && batchIndex + 1 < batchTotal ? (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onAdvanceDrill();
              }}
              disabled={isGeneratingAi}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#17191c] text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white hover:border-neutral-300 dark:hover:border-neutral-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Skip (Tab)
            </button>
          ) : null}

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              if (isCustomDrill) {
                onAdvanceDrill();
              } else {
                onReplanCurriculum();
              }
            }}
            disabled={isGeneratingAi}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#17191c] text-neutral-700 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white hover:border-neutral-300 dark:hover:border-neutral-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isGeneratingAi ? 'animate-spin' : ''}`} />
            <span>{isCustomDrill ? 'Resume 10-Drill Plan' : 'Re-plan 10'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
