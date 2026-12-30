import AsyncStorage from '@react-native-async-storage/async-storage';
import { SymbolView } from 'expo-symbols';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ayahText } from 'quran-reader';
import { getSurah, SURAHS } from '../../data/surahs';
import { Button } from '../../design/Button';
import { Card, Caption } from '../../design/Card';
import { haptic } from '../../design/haptics';
import { IconButton } from '../../design/IconButton';
import { ListGroup, ListRow } from '../../design/List';
import { PressableScale } from '../../design/PressableScale';
import { FadeIn, SkeletonGroup, SkeletonLines } from '../../design/Skeleton';
import { Text } from '../../design/Text';
import { useTheme } from '../../design/theme';
import { ayahsOf, pickRounds, rangeLabel, roundsFor, type AyahRef, type TestRange } from '../../quran/ranges';
import {
  actions,
  clockMoves,
  placeOf,
  planQuiz,
  reshuffle,
  splitAyah,
  startQuestion,
  stepQuestion,
  streakLabel,
  tally,
  verdict,
  WRITE_MS,
  written as writtenOf,
  optionText,
  type Outcome,
  type QEvent,
  type QState,
  type Question,
} from '../../quran/rangeTest';
import { loadHistory } from '../../recitation/follow/history';
import { canFollow, useFollowAlong } from '../../recitation/follow/useFollowAlong';
import { holdRecitation, useRecitation } from '../../recitation/RecitationProvider';
import { createTestVoice, within } from '../../recitation/testVoice';
import { WHOLE_AYAH } from '../../recitation/testSpans';
import { noteGoodMoment } from '../../utils/review';
import { arabicStyle, radius, space } from '../../theme/theme';
import { EMPTY_GLYPH_SIZE } from '../BookmarkSheet';
import { SheetHeader } from '../Sheet';

/** Questions in a quiz: a few more for a bigger range, never so many it drags. */
const COUNT_MIN = 5;
const COUNT_MAX = 10;
/** The microphone's stop is waited on no longer than this, and then a moment for it to let go of the
 *  audio session, before the sheikh's voice takes it. Nothing on screen ever waits on either. */
const STOP_MS = 1200;
const LET_GO_MS = 350;
/** A recitation question whose microphone isn't listening by then is asked without it. */
const MIC_WAIT_MS = 20000;
/** After the last word is written in, a breath before "Continue" is offered. */
const WRITTEN_HOLD_MS = 450;
/** The card coming in, and its shake on a slip. */
const ENTER_MS = 280;
const SHAKE = space.sm;
/** Whether the sheikh's voice is heard (muted, the words are written in alone). */
const MUTED_KEY = 'athannow.test.muted.v1';
/** Where a hidden word's ruled line runs: just under its letters, as a part of the text's size. */
const RULE_AT = 0.42;
/** The blank's width in "Fill in the missing word": the same for every word, so it gives none away. */
const BLANK_WIDTH = space.giant + space.xl;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Every ayah's words as printed in KFGQPC Hafs, from the bundled text: no connection needed. */
const wordsKept = new Map<string, string[]>();
function wordsOf(a: AyahRef): string[] {
  const k = `${a.surah}:${a.ayah}`;
  let w = wordsKept.get(k);
  if (!w) {
    w = splitAyah(ayahText(a.surah, a.ayah).arabic);
    if (w.length) wordsKept.set(k, w);
  }
  return w;
}

/** The range's ayahs as references, in order. */
const FIRST: number[] = [];
{
  let n = 0;
  for (const s of SURAHS) {
    FIRST[s.id] = n;
    n += s.totalVerses;
  }
}
function refsOf(r: TestRange): AyahRef[] {
  return ayahsOf(r).map((i) => {
    let s = 114;
    while (s > 1 && FIRST[s] > i) s--;
    return { surah: s, ayah: i - FIRST[s] + 1 };
  });
}

const versesOf = (s: number) => getSurah(s)?.totalVerses ?? 0;
const placeLabel = (a: AyahRef) => `${getSurah(a.surah)?.transliteration ?? `Surah ${a.surah}`} ${a.ayah}`;
const askLabel: Record<Question['kind'], string> = { recite: 'Recite the next ayah', next: 'Which ayah comes next?', missing: 'Fill in the missing word' };
const kindLabel: Record<Question['kind'], string> = { recite: 'Reciting', next: 'What comes next', missing: 'Missing word' };

type Plan = { status: 'loading' } | { status: 'empty' } | { status: 'error' } | { status: 'ready'; questions: Question[]; id: number };

/**
 * A quiz on a range, a question at a time: recite the ayah that comes next from memory (the words
 * written in as they're said), pick the ayah that comes next, or the word that's missing. A hint gives
 * the next word; "Show me" writes the answer in as the sheikh recites it. Then the score, and the ones
 * to review.
 */
function RangeTestSessionBody({ range, onClose }: { range: TestRange | null; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { reciter } = useRecitation();
  const follow = useFollowAlong();
  const { begin: followBegin, stop: followStop } = follow;
  const phaseNow = useRef(follow.phase.kind);
  phaseNow.current = follow.phase.kind;
  const [voice] = useState(createTestVoice);
  const [plan, setPlan] = useState<Plan>({ status: 'loading' });
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const questions = plan.status === 'ready' ? plan.questions : [];
  const q: Question | undefined = questions[index];
  const finished = plan.status === 'ready' && outcomes.length >= questions.length;
  const [qs, setQs] = useState<QState>({ step: { kind: 'asking' }, self: false, hints: 0 });
  // How many of the answer's words are written in (reciting: the ayah recited; shown, or hinted at
  // without the microphone).
  const [written, setWritten] = useState(0);
  // Whether this question's microphone has listened: until then the follower's words are the last one's.
  const [listened, setListened] = useState(false);
  const writtenNow = useRef(written);
  writtenNow.current = written;
  // How many of the ayah's first words have been recited, for "Show me" to write in from.
  const saidNow = useRef(0);

  const reciterNow = useRef(reciter);
  reciterNow.current = reciter;
  const qNow = useRef(q);
  qNow.current = q;
  const qsNow = useRef(qs);
  qsNow.current = qs;
  // The quiz while it's open: bumped as it closes, so nothing left waiting acts after it.
  const open = useRef(0);
  // The question being asked: bumped as each one starts, so the last one's voice and words stop.
  const turn = useRef(0);
  // The microphone can't be had this quiz (denied, failed): recitation questions are self checked.
  const micOff = useRef(!canFollow);
  // The microphone's stop under way, for the voice to wait on (never longer than STOP_MS).
  const stopping = useRef<Promise<unknown>>(Promise.resolve());

  const dispatch = useCallback((e: QEvent) => {
    const cur = qNow.current;
    if (!cur) return;
    setQs((s) => stepQuestion(cur, s, e));
  }, []);

  // The recitation the reader was listening to stays paused for the whole quiz.
  const on = !!range;
  useEffect(() => {
    if (!on) return;
    holdRecitation(true);
    return () => holdRecitation(false);
  }, [on]);

  const [muted, setMuted] = useState(false);
  const mutedNow = useRef(muted);
  useEffect(() => {
    AsyncStorage.getItem(MUTED_KEY)
      .then((v) => setMuted((mutedNow.current = v === '1')))
      .catch(() => {});
  }, []);
  const toggleMute = () => {
    const next = !mutedNow.current;
    mutedNow.current = next;
    setMuted(next);
    if (next) voice.stop();
    AsyncStorage.setItem(MUTED_KEY, next ? '1' : '0').catch(() => {});
  };

  /** The microphone off, never waited on by anything on screen. */
  const stopMic = useCallback(() => {
    stopping.current = within(followStop(), STOP_MS, undefined);
  }, [followStop]);

  /** An ayah heard in the sheikh's voice, once the microphone has let go; `onWord` as each word is said. */
  const hear = useCallback(
    async (a: AyahRef, onWord?: (n: number) => void, onUntimed?: () => void) => {
      if (mutedNow.current) return false;
      const mine = turn.current;
      const id = open.current;
      const live = () => turn.current === mine && open.current === id;
      await within(stopping.current, STOP_MS, undefined);
      await wait(LET_GO_MS);
      if (!live()) return false;
      return voice.passage(
        reciterNow.current,
        a.surah,
        a.ayah,
        a.ayah,
        (r) => live() && onWord?.(r.word === WHOLE_AYAH ? Number.MAX_SAFE_INTEGER : r.word),
        (timed) => !timed && live() && onUntimed?.(),
      );
    },
    [voice],
  );

  // ------------------------------------------------------------ the plan

  const build = useCallback(
    async (r: TestRange, only?: Question[]) => {
      const id = open.current;
      setPlan({ status: 'loading' });
      setIndex(0);
      setOutcomes([]);
      if (only) {
        const seed = Date.now();
        setPlan({ status: 'ready', questions: only.map((x, i) => reshuffle(x, seed + i)), id: seed });
        return;
      }
      const history = await within(loadHistory(), 1500, []);
      if (open.current !== id) return;
      const ayahs = refsOf(r);
      if (ayahs.length && !ayahs.slice(0, 3).some((a) => wordsOf(a).length)) return setPlan({ status: 'error' });
      const count = Math.min(COUNT_MAX, Math.max(COUNT_MIN, roundsFor(r)));
      const seed = Date.now();
      const list = planQuiz({ ayahs, picks: pickRounds(r, count, history), words: wordsOf, versesOf, count, canRecite: !micOff.current, seed });
      setPlan(list.length ? { status: 'ready', questions: list, id: seed } : { status: 'empty' });
    },
    [],
  );

  useEffect(() => {
    if (!range) return;
    micOff.current = !canFollow;
    void build(range);
    return () => {
      open.current++;
      turn.current++;
      voice.close();
      stopMic();
      setPlan({ status: 'loading' });
      setOutcomes([]);
      setIndex(0);
    };
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => voice.close(), [voice]);

  // ------------------------------------------------------------ each question

  const enter = useRef(new Animated.Value(1)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const panel = useRef(new Animated.Value(0)).current;
  const doShake = useCallback(() => {
    if (t.reduceMotion) return;
    shake.setValue(0);
    Animated.sequence(
      [SHAKE, -SHAKE, SHAKE * 0.6, -SHAKE * 0.6, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 55, easing: Easing.inOut(Easing.quad), useNativeDriver: true })),
    ).start();
  }, [shake, t.reduceMotion]);

  // The microphone on for a recitation question; the reciter told when it doesn't come.
  const listenFor = useCallback(
    (cur: Question) => {
      if (cur.kind !== 'recite') return;
      const mine = turn.current;
      void followBegin(cur.target.surah, cur.target.ayah, true, cur.target.surah, { until: cur.target, endCue: true });
      const watch = () => {
        if (turn.current !== mine || qsNow.current.step.kind !== 'asking' || qsNow.current.self) return;
        // The listening model coming down the first time: waited for (Show me is there meanwhile).
        if (phaseNow.current === 'downloading') return void setTimeout(watch, MIC_WAIT_MS);
        micOff.current = true;
        stopMic();
        dispatch({ type: 'micFailed' });
      };
      setTimeout(watch, MIC_WAIT_MS);
    },
    [followBegin, dispatch, stopMic],
  );

  const qKey = plan.status === 'ready' ? `${plan.id}:${index}` : '';
  useEffect(() => {
    if (!q || finished) return;
    turn.current++;
    voice.stop();
    setWritten(0);
    setListened(false);
    saidNow.current = 0;
    setQs(startQuestion(q, micOff.current));
    panel.setValue(0);
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: t.reduceMotion ? 0 : ENTER_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    AccessibilityInfo.announceForAccessibility(`Question ${index + 1} of ${questions.length}. ${askLabel[q.kind]}`);
    if (q.kind === 'recite' && !micOff.current) listenFor(q);
  }, [qKey, finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // The microphone's news, for the recitation question it was started for.
  const target = q?.kind === 'recite' ? q.target : null;
  const card = listened ? follow.card : null;
  const targetIdx = useMemo(() => {
    if (!card || !target) return [] as number[];
    const out: number[] = [];
    card.words.forEach((w, i) => {
      if ((w.surah ?? target.surah) === target.surah && w.ayah === target.ayah) out.push(i);
    });
    return out;
  }, [card, target]);
  const slipsNow = () => {
    if (!card) return 0;
    let n = 0, prev = false;
    for (const i of targetIdx) {
      const slip = card.status[i] === 'missed' || card.status[i] === 'wrong';
      if (slip && !prev) n++;
      prev = slip;
    }
    return n;
  };
  useEffect(() => {
    const step = qsNow.current.step.kind;
    if (qNow.current?.kind !== 'recite' || qsNow.current.self) return;
    const k = follow.phase.kind;
    if (k === 'listening' && step === 'asking') {
      setListened(true);
      dispatch({ type: 'listening' });
    }
    else if (k === 'done' && step === 'listening') dispatch({ type: 'heard', slips: slipsNow() });
    else if (k === 'denied' || k === 'error' || (k === 'off' && step === 'listening' && AppState.currentState === 'active')) {
      micOff.current = true;
      dispatch({ type: 'micFailed' });
    }
  }, [follow.phase.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // Felt as it's recited: a tick for each word come right, a shake for a slip.
  const listening = qs.step.kind === 'listening';
  const saidCount = card && listening ? targetIdx.filter((i) => i <= card.shown || card.peeked.has(i)).length : 0;
  const slipCount = listening ? slipsNow() : 0;
  const felt = useRef({ said: 0, slips: 0 });
  useEffect(() => {
    if (!listening) return void (felt.current = { said: 0, slips: 0 });
    if (slipCount > felt.current.slips) doShake();
    else if (saidCount > felt.current.said) haptic.select();
    felt.current = { said: saidCount, slips: slipCount };
  }, [listening, saidCount, slipCount, doShake]);

  // Back from the background mid-recitation: listening again (the follower stops itself as it goes).
  useEffect(() => {
    if (!range) return;
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        away = true;
        voice.stop();
      }
      const cur = qNow.current;
      if (state !== 'active' || !away) return;
      away = false;
      if (cur?.kind === 'recite' && !qsNow.current.self && (qsNow.current.step.kind === 'listening' || qsNow.current.step.kind === 'asking')) {
        turn.current++;
        setQs(startQuestion(cur, false));
        listenFor(cur);
      }
    });
    return () => sub.remove();
  }, [range, voice, listenFor]);

  // ------------------------------------------------------------ writing the answer in

  const total = q?.kind === 'recite' ? wordsOf(q.target).length : 0;
  useEffect(() => {
    if (qs.step.kind !== 'revealing' || !q || q.kind !== 'recite') return;
    const mine = turn.current;
    const live = () => turn.current === mine;
    const t0 = Date.now();
    let voiced = 0;
    let lastVoiceAt: number | null = null;
    let untimed = false;
    // The words' own clock, once it has started (the voice silent past its grace, or a pause in it),
    // keeps going until the voice is ahead of it again.
    let running = false;
    // From the words already there: those recited, or hinted at.
    let clock = Math.max(writtenNow.current, saidNow.current);
    setWritten(clock);
    void hear(q.target, (n) => {
      voiced = Math.max(voiced, n);
      lastVoiceAt = Date.now() - t0;
      if (voiced >= clock) running = false;
      setWritten((w) => Math.max(w, writtenOf(total, voiced, clock)));
    }, () => (untimed = true));
    let done = false;
    const tick = setInterval(() => {
      if (!live()) return clearInterval(tick);
      const now = Date.now() - t0;
      if (running || clockMoves({ now, lastVoiceAt, muted: mutedNow.current || untimed })) {
        running = true;
        clock = Math.max(clock, voiced) + 1;
      }
      const w = writtenOf(total, voiced, clock);
      setWritten((x) => Math.max(x, w));
      if (w >= total && !done) {
        done = true;
        clearInterval(tick);
        setTimeout(() => live() && dispatch({ type: 'revealed' }), WRITTEN_HOLD_MS);
      }
    }, WRITE_MS);
    return () => clearInterval(tick);
  }, [qs.step.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  if (listening && card) {
    const k = targetIdx.findIndex((i) => !(i <= card.shown || card.peeked.has(i)));
    saidNow.current = k < 0 ? targetIdx.length : k;
  }

  // ------------------------------------------------------------ answered

  const answered = qs.step.kind === 'answered' ? qs.step : null;
  useEffect(() => {
    if (!answered || !q) return;
    if (answered.outcome === 'right') haptic.success();
    else if (answered.outcome === 'wrong') {
      haptic.warning();
      doShake();
    }
    Animated.timing(panel, { toValue: 1, duration: t.reduceMotion ? 0 : ENTER_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    AccessibilityInfo.announceForAccessibility(feedback(q, answered.outcome).title);
    // The answer in the sheikh's voice: the ayah that comes next, the ayah with its word, the ayah
    // recited with a slip. Never one recited clean: that was the reciter's own.
    if (q.kind === 'next') void hear(q.options[q.answer]);
    else if (q.kind === 'missing') void hear(q.ayah);
    else if (answered.outcome === 'wrong' && !qs.self) void hear(q.target);
  }, [answered?.outcome]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------ the controls

  const act = {
    choose: (i: number) => {
      if (!q || q.kind === 'recite' || qs.step.kind !== 'asking') return;
      dispatch({ type: 'choose', index: i, correct: i === q.answer });
    },
    hint: () => {
      if (!q || q.kind !== 'recite') return;
      haptic.light();
      if (qs.self) setWritten((w) => Math.min(total, w + 1));
      else follow.peek('word');
      dispatch({ type: 'hint' });
    },
    show: () => {
      if (!q) return;
      voice.stop();
      if (q.kind === 'recite' && !qs.self) stopMic();
      dispatch({ type: 'show' });
    },
    finish: () => {
      turn.current++;
      setWritten(total);
      dispatch({ type: 'revealed' });
    },
    grade: (had: boolean) => dispatch({ type: 'grade', had }),
    next: () => {
      if (!answered) return;
      turn.current++;
      voice.stop();
      if (q?.kind === 'recite' && follow.phase.kind === 'listening') stopMic();
      setOutcomes((o) => [...o.slice(0, index), answered.outcome]);
      if (index + 1 < questions.length) setIndex(index + 1);
    },
    hearPrompt: (a: AyahRef) => {
      voice.stop();
      turn.current++;
      void hear(a);
    },
  };

  const score = tally(outcomes);
  // A quiz gone well is a good moment to ask for a rating.
  useEffect(() => {
    if (finished && score.right * 2 >= questions.length) noteGoodMoment().catch(() => {});
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // The screen coming up, and going: a cover of the page's own colour fades away, and back.
  const cover = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!range) return;
    cover.setValue(1);
    Animated.timing(cover, { toValue: 0, duration: t.reduceMotion ? 0 : 240, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  const leaving = useRef(false);
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    turn.current++;
    voice.stop();
    stopMic();
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      leaving.current = false;
      onClose();
    };
    Animated.timing(cover, { toValue: 1, duration: t.reduceMotion ? 0 : 180, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(go);
    // Closed even if the fade never reports back.
    setTimeout(go, 400);
  }, [cover, onClose, t.reduceMotion, voice, stopMic]);

  if (!range) return null;

  const title = finished ? 'How it went' : plan.status === 'ready' ? `${Math.min(index + 1, questions.length)} of ${questions.length}` : 'Memorize';
  const liveStreak = answered ? (answered.outcome === 'right' ? score.streak + 1 : 0) : score.streak;
  const subtitle = finished || plan.status !== 'ready' ? rangeLabel(range) : streakLabel(liveStreak) || rangeLabel(range);

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 30, backgroundColor: t.c.bg }]}>
      <SheetHeader
        title={title}
        subtitle={subtitle}
        right={finished ? null : <IconButton name={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} onPress={toggleMute} label={muted ? 'Turn the reciter on' : 'Mute the reciter'} hint={muted ? 'Answers are recited as they show' : 'Answers show without the reciter'} />}
        onClose={leave}
        closeLabel="End the quiz"
        top={insets.top + t.spacing.sm}
      />
      {plan.status === 'loading' ? (
        <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xxl }}>
          <SkeletonGroup label="Getting the questions ready">
            <Card feature style={{ gap: t.spacing.lg }}>
              <SkeletonLines lines={1} height={t.spacing.md} on="surface1" />
              <SkeletonLines lines={3} height={t.spacing.lg} gap={t.spacing.lg} on="surface1" align="right" />
            </Card>
          </SkeletonGroup>
        </View>
      ) : plan.status === 'empty' || plan.status === 'error' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.spacing.lg, paddingHorizontal: t.spacing.xxl, paddingBottom: insets.bottom + t.spacing.xxl }}>
          <SymbolView name={plan.status === 'empty' ? 'text.book.closed' : 'exclamationmark.triangle'} size={EMPTY_GLYPH_SIZE} tintColor={t.c.textSecondary} style={{ width: space.xxxl, height: space.xxxl }} />
          <Text variant="body" color="textSecondary" style={{ textAlign: 'center' }}>
            {plan.status === 'empty' ? 'This range is too short for a quiz. Add a few more ayahs and try again.' : "Couldn't open these ayahs. Try again in a moment."}
          </Text>
          {plan.status === 'error' ? <Button label="Try again" onPress={() => void build(range)} /> : <Button label="Done" variant="secondary" onPress={leave} />}
        </View>
      ) : finished ? (
        <Results questions={questions} outcomes={outcomes} onReview={(list) => void build(range, list)} onAgain={() => void build(range)} onDone={leave} />
      ) : q ? (
        <View style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: t.spacing.xl }} showsVerticalScrollIndicator={false}>
            <Animated.View
              style={{
                opacity: enter,
                transform: [{ translateX: Animated.add(shake, enter.interpolate({ inputRange: [0, 1], outputRange: [t.reduceMotion ? 0 : space.xxl, 0] })) }],
              }}
            >
              <QuestionCard
                q={q}
                qs={qs}
                written={written}
                card={card}
                targetIdx={targetIdx}
                phase={follow.phase}
                onChoose={act.choose}
                onHearPrompt={act.hearPrompt}
                muted={muted}
              />
            </Animated.View>
          </ScrollView>
          <Footer q={q} qs={qs} panel={panel} insetBottom={insets.bottom} last={index + 1 >= questions.length} act={act} streak={score.streak} />
        </View>
      ) : null}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.c.bg, opacity: cover }]} />
    </View>
  );
}

// ---------------------------------------------------------------- the card

type FollowCard = ReturnType<typeof useFollowAlong>['card'];
type FollowPhase = ReturnType<typeof useFollowAlong>['phase'];

/** An ayah in the mushaf's face, right to left, centred. */
function Ayah({ words, size = 'ayahLarge' }: { words: string[]; size?: 'ayah' | 'ayahLarge' }) {
  const t = useTheme();
  return (
    <RNText maxFontSizeMultiplier={1.4} style={[arabicStyle(size), { color: t.c.text, textAlign: 'center', writingDirection: 'rtl' }]}>
      {words.join(' ')}
    </RNText>
  );
}

/** A word of an answer: a ruled line to write on until it comes, then the word, rising into place. */
function Word({ text, shown, slip }: { text: string; shown: boolean; slip?: boolean }) {
  const t = useTheme();
  const size = arabicStyle('ayahLarge').fontSize as number;
  const v = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: shown ? 1 : 0, duration: shown ? (t.reduceMotion ? 120 : 260) : 0, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [shown, v, t.reduceMotion]);
  return (
    <View accessibilityElementsHidden={!shown} importantForAccessibility={shown ? 'yes' : 'no-hide-descendants'} style={{ paddingHorizontal: t.spacing.xs }}>
      {shown ? null : <View style={{ position: 'absolute', left: t.spacing.xs, right: t.spacing.xs, bottom: size * RULE_AT, height: space.xxs, borderRadius: radius.pill, backgroundColor: t.c.surface3 }} />}
      <Animated.Text
        maxFontSizeMultiplier={1.4}
        style={[
          arabicStyle('ayahLarge'),
          {
            color: slip ? t.c.danger : t.c.text,
            opacity: v,
            transform: t.reduceMotion ? [] : [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [space.sm, 0] }) }],
          },
        ]}
      >
        {text}
      </Animated.Text>
    </View>
  );
}

function QuestionCard({
  q,
  qs,
  written,
  card,
  targetIdx,
  phase,
  onChoose,
  onHearPrompt,
  muted,
}: {
  q: Question;
  qs: QState;
  written: number;
  card: FollowCard;
  targetIdx: number[];
  phase: FollowPhase;
  onChoose: (i: number) => void;
  onHearPrompt: (a: AyahRef) => void;
  muted: boolean;
}) {
  const t = useTheme();
  const step = qs.step;
  const answered = step.kind === 'answered' ? step : null;
  const prompt = q.kind === 'missing' ? null : q.prompt;
  const busy = step.kind === 'listening' || (q.kind === 'recite' && !qs.self && step.kind === 'asking');

  return (
    <Card feature style={{ gap: t.spacing.xl, paddingVertical: t.spacing.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
        <View style={{ flex: 1, gap: t.spacing.xxs }}>
          <Text variant="headline" header>
            {askLabel[q.kind]}
          </Text>
          <Text variant="footnote" color="textSecondary">
            {q.kind === 'recite' ? `After ${placeLabel(q.prompt)}` : placeLabel(placeOf(q))}
          </Text>
        </View>
        {prompt && !muted ? <IconButton name="speaker.wave.2" label="Hear this ayah" onPress={() => onHearPrompt(prompt)} disabled={busy} /> : null}
      </View>

      {q.kind === 'missing' ? (
        <MissingAyah q={q} answered={!!answered} />
      ) : (
        <Ayah words={wordsOf(q.prompt)} />
      )}

      {q.kind === 'recite' ? (
        <View style={{ gap: t.spacing.lg }}>
          <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.c.hairline }} />
          <ReciteAnswer q={q} qs={qs} written={written} card={card} targetIdx={targetIdx} />
          <ReciteStatus qs={qs} phase={phase} />
        </View>
      ) : (
        <Options q={q} answered={answered} onChoose={onChoose} />
      )}
    </Card>
  );
}

/** "Fill in the missing word": the ayah with a blank where its word goes, filled in once answered. */
function MissingAyah({ q, answered }: { q: Extract<Question, { kind: 'missing' }>; answered: boolean }) {
  const t = useTheme();
  const words = wordsOf(q.ayah);
  const size = arabicStyle('ayahLarge').fontSize as number;
  return (
    <View accessible accessibilityLabel={answered ? 'The ayah, filled in' : 'The ayah, with a word missing'} style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
      {words.map((w, i) =>
        i === q.blank ? (
          answered ? (
            <Word key={i} text={w} shown />
          ) : (
            <View key={i} style={{ width: BLANK_WIDTH, height: arabicStyle('ayahLarge').lineHeight as number, marginHorizontal: t.spacing.xs }}>
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: size * RULE_AT, height: space.xxs, borderRadius: radius.pill, backgroundColor: t.c.accent }} />
            </View>
          )
        ) : (
          <RNText key={i} maxFontSizeMultiplier={1.4} style={[arabicStyle('ayahLarge'), { color: t.c.text, paddingHorizontal: t.spacing.xs }]}>
            {w}
          </RNText>
        ),
      )}
    </View>
  );
}

/** The choices: tiles to tap, the right one marked in green once answered and a wrong pick in red. */
function Options({ q, answered, onChoose }: { q: Extract<Question, { kind: 'next' | 'missing' }>; answered: { outcome: Outcome; chosen?: number } | null; onChoose: (i: number) => void }) {
  const t = useTheme();
  const texts = q.kind === 'next' ? q.options.map((a) => optionText(wordsOf(a))) : q.options;
  const grid = q.kind === 'missing';
  return (
    <View style={{ gap: t.spacing.sm, flexDirection: grid ? 'row' : 'column', flexWrap: grid ? 'wrap' : 'nowrap' }}>
      {texts.map((text, i) => {
        const right = answered && i === q.answer;
        const wrong = answered && answered.chosen === i && i !== q.answer;
        const color = right ? t.c.success : wrong ? t.c.danger : t.c.text;
        const state = right ? 'The answer' : wrong ? 'Your pick, not this one' : undefined;
        return (
          <PressableScale
            key={i}
            onPress={() => onChoose(i)}
            disabled={!!answered}
            accessibilityRole="button"
            accessibilityLabel={state ? `${text}. ${state}` : text}
            accessibilityState={{ disabled: !!answered, selected: answered?.chosen === i }}
            style={{ flexBasis: grid ? '48%' : undefined, flexGrow: grid ? 1 : undefined }}
          >
            <View
              style={{
                minHeight: space.huge + space.md,
                paddingHorizontal: t.spacing.lg,
                paddingVertical: t.spacing.sm,
                borderRadius: t.radii.lg,
                borderCurve: 'continuous',
                backgroundColor: t.c.surface2,
                flexDirection: 'row',
                alignItems: 'center',
                gap: t.spacing.sm,
              }}
            >
              {right || wrong ? <SymbolView name={right ? 'circle.fill' : 'xmark'} size={space.md} weight="bold" tintColor={color} style={{ width: space.lg, height: space.lg }} /> : null}
              <RNText maxFontSizeMultiplier={1.4} style={[arabicStyle(grid ? 'ayahLarge' : 'ayah'), { flex: 1, color, textAlign: grid ? 'center' : 'right', writingDirection: 'rtl' }]}>
                {text}
              </RNText>
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** The ayah being recited: its words written in as they're said (or shown), a slip in red. */
function ReciteAnswer({ q, qs, written, card, targetIdx }: { q: Extract<Question, { kind: 'recite' }>; qs: QState; written: number; card: FollowCard; targetIdx: number[] }) {
  const words = wordsOf(q.target);
  const step = qs.step.kind;
  const all = step === 'answered' || step === 'checking';
  return (
    <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
      {words.map((w, k) => {
        const i = card && !qs.self ? targetIdx[k] : undefined;
        const said = i != null && card != null && (i <= card.shown || card.peeked.has(i));
        const st = i != null ? card?.status[i] : undefined;
        const slip = (st === 'missed' || st === 'wrong') && (said || all);
        return <Word key={k} text={w} shown={all || said || k < written} slip={slip} />;
      })}
    </View>
  );
}

/** What the microphone is doing, in a word, and what to do. */
function ReciteStatus({ qs, phase }: { qs: QState; phase: FollowPhase }) {
  const t = useTheme();
  const step = qs.step.kind;
  let line = '';
  let note = '';
  if (step === 'revealing') line = 'Listen';
  else if (step === 'checking') {
    line = 'Did you have it?';
    note = 'Be honest, it only helps.';
  } else if (step === 'answered') return null;
  else if (qs.self) {
    line = 'Recite it to yourself';
    note = 'Then tap Show me to check.';
  } else if (step === 'listening') {
    line = 'Listening';
    note = 'Recite it from memory.';
  } else {
    line = 'Getting ready';
    note = phase.kind === 'downloading' ? `Getting the listening model, ${Math.round(phase.progress * 100)}%` : '';
  }
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={note ? `${line}. ${note}` : line} style={{ alignItems: 'center', gap: t.spacing.xxs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.xs }}>
        {step === 'listening' ? <SymbolView name="waveform" size={space.lg} tintColor={t.c.accentText} animationSpec={t.reduceMotion ? undefined : { repeating: true, variableAnimationSpec: { iterative: true, dimInactiveLayers: true, reversing: true } }} style={{ width: space.xl, height: space.xl }} /> : null}
        <Text variant="subhead" style={{ fontWeight: '600' }}>
          {line}
        </Text>
      </View>
      {note ? (
        <FadeIn key={note}>
          <Text variant="footnote" color="textSecondary" style={{ textAlign: 'center' }}>
            {note}
          </Text>
        </FadeIn>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- the footer

function feedback(q: Question, outcome: Outcome, hints = 0, streak = 0): { title: string; note: string } {
  if (outcome === 'right') {
    const run = streakLabel(streak);
    return { title: q.kind === 'recite' ? 'Recited well' : 'Right', note: hints ? (hints > 1 ? `With ${hints} hints` : 'With a hint') : run || (q.kind === 'recite' ? 'Every word in its place.' : '') };
  }
  if (outcome === 'wrong') return { title: 'Not quite', note: q.kind === 'recite' ? 'The slips are marked in red.' : 'The answer is marked in green.' };
  return { title: 'Here it is', note: "It's kept for you to review." };
}

function Footer({
  q,
  qs,
  panel,
  insetBottom,
  last,
  streak,
  act,
}: {
  q: Question;
  qs: QState;
  panel: Animated.Value;
  insetBottom: number;
  last: boolean;
  streak: number;
  act: { hint: () => void; show: () => void; finish: () => void; grade: (had: boolean) => void; next: () => void };
}) {
  const t = useTheme();
  const can = actions(q, qs);
  const step = qs.step;
  const pad = { paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md, paddingBottom: insetBottom + t.spacing.md, gap: t.spacing.md } as const;

  if (step.kind === 'answered') {
    const f = feedback(q, step.outcome, qs.hints, step.outcome === 'right' ? streak + 1 : 0);
    const color = step.outcome === 'right' ? 'success' : step.outcome === 'wrong' ? 'danger' : 'text';
    return (
      <Animated.View
        style={[
          pad,
          {
            backgroundColor: t.c.surface1,
            borderTopLeftRadius: t.radii.feature,
            borderTopRightRadius: t.radii.feature,
            borderCurve: 'continuous',
            opacity: panel,
            transform: t.reduceMotion ? [] : [{ translateY: panel.interpolate({ inputRange: [0, 1], outputRange: [space.xl, 0] }) }],
          },
        ]}
      >
        <View accessible accessibilityLabel={f.note ? `${f.title}. ${f.note}` : f.title} style={{ gap: t.spacing.xxs }}>
          <Text variant="title3" color={color}>
            {f.title}
          </Text>
          {f.note ? (
            <Text variant="subhead" color="textSecondary">
              {f.note}
            </Text>
          ) : null}
        </View>
        <Button label={last ? 'See how it went' : 'Continue'} fullWidth onPress={act.next} haptic="light" />
      </Animated.View>
    );
  }

  return (
    <View style={pad}>
      {can.includes('grade') ? (
        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button label="Not yet" variant="secondary" fullWidth onPress={() => act.grade(false)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="I had it" fullWidth onPress={() => act.grade(true)} />
          </View>
        </View>
      ) : can.includes('finish') ? (
        <Button label="Continue" variant="secondary" fullWidth onPress={act.finish} accessibilityHint="Shows the rest of the ayah at once" />
      ) : (
        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          {q.kind === 'recite' ? (
            <View style={{ flex: 1 }}>
              <Button label="Hint" icon="lightbulb" variant="secondary" fullWidth disabled={!can.includes('hint')} onPress={act.hint} accessibilityHint="Shows the next word" />
            </View>
          ) : null}
          <View style={{ flex: 1 }}>
            <Button label="Show me" icon={q.kind === 'recite' ? 'speaker.wave.2' : 'eye'} variant={q.kind === 'recite' ? 'primary' : 'ghost'} fullWidth onPress={act.show} accessibilityHint={q.kind === 'recite' ? 'Writes the ayah in as the reciter recites it' : 'Shows the answer'} />
          </View>
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- the end

function Results({ questions, outcomes, onReview, onAgain, onDone }: { questions: Question[]; outcomes: Outcome[]; onReview: (list: Question[]) => void; onAgain: () => void; onDone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const score = tally(outcomes);
  const missed = score.missed.map((i) => questions[i]);
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: t.reduceMotion ? 0 : 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    AccessibilityInfo.announceForAccessibility(`${score.right} of ${questions.length}. ${verdict(score.right, questions.length)}`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: insets.bottom + t.spacing.xxl, gap: t.spacing.xl }}>
      <Animated.View
        accessible
        accessibilityLabel={`${score.right} of ${questions.length} right. ${verdict(score.right, questions.length)}`}
        style={{ alignItems: 'center', paddingTop: t.spacing.xxl, gap: t.spacing.xs, opacity: v, transform: t.reduceMotion ? [] : [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }}
      >
        <Text variant="hero">{`${score.right} of ${questions.length}`}</Text>
        <Text variant="title3">{verdict(score.right, questions.length)}</Text>
        {score.best >= 2 ? (
          <Text variant="subhead" color="textSecondary">
            {`Best run, ${score.best} in a row`}
          </Text>
        ) : null}
      </Animated.View>
      {missed.length ? (
        <View style={{ gap: t.spacing.xs }}>
          <Caption style={{ paddingHorizontal: t.spacing.xs }}>To review</Caption>
          <ListGroup>
            {score.missed.map((i) => {
              const x = questions[i];
              return (
                <ListRow
                  key={i}
                  icon={outcomes[i] === 'shown' ? 'eye' : 'arrow.uturn.backward'}
                  title={placeLabel(placeOf(x))}
                  subtitle={kindLabel[x.kind]}
                  value={outcomes[i] === 'shown' ? 'Shown' : 'Missed'}
                />
              );
            })}
          </ListGroup>
        </View>
      ) : null}
      <View style={{ gap: t.spacing.sm }}>
        {missed.length ? <Button label="Review mistakes" fullWidth onPress={() => onReview(missed)} /> : null}
        <Button label="Try again" variant={missed.length ? 'secondary' : 'primary'} fullWidth onPress={onAgain} />
        <Button label="Done" variant="ghost" fullWidth onPress={onDone} />
      </View>
    </ScrollView>
  );
}

/** Redrawn only when what it's given changes (the reader redraws often while a recitation is followed). */
export const RangeTestSession = React.memo(RangeTestSessionBody);
