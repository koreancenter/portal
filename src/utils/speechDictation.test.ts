import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractSpeechTranscripts,
  formatDictationInsertion,
  getSpeechRecognitionConstructor,
  localeToSpeechLang,
  mapSpeechErrorCode,
} from './speechDictation';

test('localeToSpeechLang maps Korean, English, and Indonesian locales cleanly', () => {
  assert.equal(localeToSpeechLang('ko'), 'ko-KR');
  assert.equal(localeToSpeechLang('en'), 'en-US');
  assert.equal(localeToSpeechLang('id'), 'id-ID');
});

test('getSpeechRecognitionConstructor detects standard and webkit constructors safely', () => {
  class FakeSpeech {}
  assert.equal(getSpeechRecognitionConstructor({ SpeechRecognition: FakeSpeech }), FakeSpeech);
  assert.equal(
    getSpeechRecognitionConstructor({ webkitSpeechRecognition: FakeSpeech }),
    FakeSpeech
  );
  assert.equal(getSpeechRecognitionConstructor({}), null);
  assert.equal(getSpeechRecognitionConstructor(null), null);
});

test('extractSpeechTranscripts separates finalized and interim segments starting at resultIndex', () => {
  const results = [
    { isFinal: true, length: 1, 0: { transcript: 'Previously finalized.' } },
    { isFinal: true, length: 1, 0: { transcript: 'New finalized sentence.' } },
    { isFinal: false, length: 1, 0: { transcript: 'still speaking...' } },
  ];

  const extracted = extractSpeechTranscripts(results, 1);
  assert.equal(extracted.finalText, 'New finalized sentence.');
  assert.equal(extracted.interimText, 'still speaking...');
});

test('formatDictationInsertion normalizes whitespace and respects leading space flag', () => {
  assert.equal(formatDictationInsertion('  hello   world  ', false), 'hello world');
  assert.equal(formatDictationInsertion('  hello   world  ', true), ' hello world');
  assert.equal(formatDictationInsertion('   ', true), '');
});

test('mapSpeechErrorCode classifies SpeechRecognition errors cleanly', () => {
  assert.equal(mapSpeechErrorCode('not-allowed'), 'not_allowed');
  assert.equal(mapSpeechErrorCode('service-not-allowed'), 'not_allowed');
  assert.equal(mapSpeechErrorCode('no-speech'), 'no_speech');
  assert.equal(mapSpeechErrorCode('audio-capture'), 'audio_capture');
  assert.equal(mapSpeechErrorCode('network'), 'network');
  assert.equal(mapSpeechErrorCode('aborted'), 'unknown');
});
