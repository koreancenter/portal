import type { Locale } from '../types';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionConstructor(
  win: unknown = typeof window !== 'undefined' ? window : undefined
): SpeechRecognitionConstructor | null {
  if (!win || typeof win !== 'object') return null;
  const record = win as Record<string, unknown>;
  const ctor = record.SpeechRecognition ?? record.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionConstructor) : null;
}

export function localeToSpeechLang(locale: Locale): string {
  switch (locale) {
    case 'ko':
      return 'ko-KR';
    case 'id':
      return 'id-ID';
    case 'en':
    default:
      return 'en-US';
  }
}

export function extractSpeechTranscripts(
  results: ArrayLike<SpeechRecognitionResultLike>,
  startIndex = 0
): { finalText: string; interimText: string } {
  const finalParts: string[] = [];
  const interimParts: string[] = [];

  const safeStart = Math.max(0, startIndex);
  for (let i = safeStart; i < results.length; i++) {
    const result = results[i];
    const transcript = result?.[0]?.transcript?.trim();
    if (!transcript) continue;
    if (result.isFinal) {
      finalParts.push(transcript);
    } else {
      interimParts.push(transcript);
    }
  }

  return {
    finalText: finalParts.join(' ').trim(),
    interimText: interimParts.join(' ').trim(),
  };
}

export function formatDictationInsertion(chunk: string, needsLeadingSpace: boolean): string {
  const cleaned = chunk.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return needsLeadingSpace ? ` ${cleaned}` : cleaned;
}

export type SpeechErrorCategory =
  | 'not_allowed'
  | 'no_speech'
  | 'audio_capture'
  | 'network'
  | 'unsupported'
  | 'unknown';

export function mapSpeechErrorCode(code: string): SpeechErrorCategory {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'not_allowed';
    case 'no-speech':
      return 'no_speech';
    case 'audio-capture':
      return 'audio_capture';
    case 'network':
      return 'network';
    case 'unsupported':
      return 'unsupported';
    default:
      return 'unknown';
  }
}
