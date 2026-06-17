import { useState, useEffect, useRef } from 'react';

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const supported = !!SpeechRecognition;

export default function VoiceInput({ onComplete, placeholder = 'Tap the mic and speak, or type below' }) {
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [finalText, setFinalText] = useState('');
  const [manualEdit, setManualEdit] = useState('');
  const [isManual, setIsManual] = useState(false);
  const [error, setError] = useState(null);
  const recognitionRef = useRef(null);
  const finalRef = useRef('');

  useEffect(() => {
    return () => recognitionRef.current?.abort();
  }, []);

  // The displayed value: if user manually edited, use that; otherwise final + interim
  const displayValue = isManual
    ? manualEdit
    : finalText + (interimText ? (finalText ? ' ' : '') + interimText : '');

  function startListening() {
    if (!supported) return;
    setError(null);
    setIsManual(false);
    // Seed finalRef with any existing manual text so we append to it
    finalRef.current = isManual ? manualEdit : finalText;
    setFinalText(finalRef.current);
    setInterimText('');

    const rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    recognitionRef.current = rec;

    rec.onresult = (e) => {
      let interim = '';
      let final = finalRef.current;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) {
          final += (final ? ' ' : '') + t.trim();
          finalRef.current = final;
          setFinalText(final);
          setInterimText('');
        } else {
          interim = t;
          setInterimText(interim);
        }
      }
    };

    rec.onerror = (e) => {
      if (e.error !== 'aborted') setError('Mic error: ' + e.error);
      setListening(false);
      setInterimText('');
    };

    rec.onend = () => {
      setListening(false);
      setInterimText('');
    };

    rec.start();
    setListening(true);
  }

  function stopListening() {
    recognitionRef.current?.stop();
    setListening(false);
  }

  function handleManualChange(e) {
    setIsManual(true);
    setManualEdit(e.target.value);
  }

  function handleSubmit() {
    const val = displayValue.trim();
    if (!val) return;
    onComplete(val);
  }

  function clearAll() {
    setFinalText('');
    setInterimText('');
    setManualEdit('');
    setIsManual(false);
    finalRef.current = '';
  }

  const hasContent = displayValue.trim().length > 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Big mic button */}
      <div className="flex justify-center">
        <button
          onPointerDown={supported ? startListening : undefined}
          onPointerUp={supported ? stopListening : undefined}
          onPointerLeave={listening ? stopListening : undefined}
          disabled={!supported}
          className={`
            w-24 h-24 rounded-full flex items-center justify-center transition-all duration-150 select-none touch-none
            ${listening
              ? 'bg-red-500 scale-110 shadow-[0_0_0_16px_rgba(239,68,68,0.15)]'
              : 'bg-violet-600 hover:bg-violet-500 active:scale-95 shadow-lg'}
            ${!supported ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
          `}
          aria-label={listening ? 'Stop recording' : 'Start recording'}
        >
          <MicIcon listening={listening} />
        </button>
      </div>

      {/* Status line */}
      <p className="text-center text-sm text-zinc-500 min-h-[20px]">
        {!supported
          ? 'Voice not supported — type your answer below'
          : listening
          ? '🔴 Listening…'
          : hasContent
          ? 'Hold to keep talking, or edit below'
          : 'Hold the mic button and speak'}
      </p>

      {/* Transcript box — shows live interim in muted color */}
      <div className="relative">
        {listening && !isManual ? (
          // Live view — split final (bright) and interim (muted)
          <div className="w-full min-h-[100px] bg-zinc-900 border border-violet-600 rounded-xl px-4 py-3 text-sm leading-relaxed">
            <span className="text-zinc-100">{finalText}{finalText && interimText ? ' ' : ''}</span>
            <span className="text-zinc-500 italic">{interimText}</span>
            {!finalText && !interimText && (
              <span className="text-zinc-600">Listening…</span>
            )}
          </div>
        ) : (
          // Editable textarea when not actively listening
          <textarea
            value={displayValue}
            onChange={handleManualChange}
            placeholder={placeholder}
            rows={4}
            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-zinc-100 text-sm placeholder-zinc-600 resize-none focus:outline-none focus:border-violet-500 transition-colors leading-relaxed"
          />
        )}

        {/* Clear button */}
        {hasContent && !listening && (
          <button
            onClick={clearAll}
            className="absolute top-2 right-2 text-zinc-600 hover:text-zinc-400 text-xs px-2 py-1 rounded"
          >
            clear
          </button>
        )}
      </div>

      {error && <p className="text-red-400 text-xs">{error}</p>}

      {/* Submit */}
      <button
        onClick={handleSubmit}
        disabled={!hasContent || listening}
        className="w-full py-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-30 disabled:cursor-not-allowed text-white font-semibold text-base transition-colors"
      >
        Continue →
      </button>
    </div>
  );
}

function MicIcon({ listening }) {
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="2" width="6" height="11" rx="3" className={listening ? 'animate-pulse' : ''} />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="19" x2="12" y2="22" />
      <line x1="8" y1="22" x2="16" y2="22" />
    </svg>
  );
}
