import { useState } from 'react';
import { Link } from 'react-router-dom';
import { TONES, ALPHABET, CONSONANT_GROUPS, VOWEL_GROUPS, MINIMAL_PAIRS, TONE_RULES } from '../content/pronunciation';
import SpeakButton from '../components/SpeakButton';
import ShadowingRecorder from '../components/ShadowingRecorder';
import ToneInstrument from '../components/ToneInstrument';
import Popover from '../components/Popover';
import Icon from '../components/Icons';

export default function PronunciationPage() {
  const [showAllLetters, setShowAllLetters] = useState(false);
  const [ruleIndex, setRuleIndex] = useState<number | null>(null);
  const [pairIndex, setPairIndex] = useState<number | null>(null);

  return (
    <div className="container pronunciation-page">
      <header className="page-intro">
        <div><span className="eyebrow"><span className="eyebrow-line" /> PHÁT ÂM</span><h1>发音中心</h1></div>
        <div className="pronunciation-word"><span className="vi">nghe</span><span>听</span><Icon name="arrow" size={17} /><span className="vi">nói</span><span>说</span></div>
      </header>

      <section className="section tone-lab">
        <div className="section-heading-row"><h2>六个声调</h2><span className="section-symbol vi">a á à ả ã ạ</span><span className="sr-only">记忆钩子</span></div>
        <div className="tone-lab-grid">
          <ToneInstrument />
          <div className="tone-detail-stack">
            {TONES.map((tone) => (
              <div className="tone-detail" key={tone.name}>
                <svg viewBox="0 0 70 54" aria-hidden="true"><path className="tone-guide" d="M2 27h66" /><path className="tone-contour" d={tone.contour} /></svg>
                <span><strong>{tone.name}</strong><span className="tone-example"><span className="vi">{tone.example.vi}</span> {tone.example.zh}</span></span>
                <SpeakButton text={tone.example.vi} />
                <details className="tone-note"><summary aria-label={`${tone.name}发音提示`}><Icon name="spark" size={16} /></summary><div><strong>记忆钩子</strong><p>{tone.zhFeel}</p></div></details>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-heading-row"><h2>29 个字母</h2><span className="section-symbol vi">A Ă Â</span></div>
        <div className="alphabet-grid">
          {ALPHABET.slice(0, showAllLetters ? ALPHABET.length : 12).map((a) => (
            <button type="button" className="card word-card alphabet-card" key={a.letter} onClick={(event) => event.currentTarget.querySelector<HTMLButtonElement>('.speak-btn')?.click()}>
              <span className="vi alphabet-letter">{a.letter}</span>
              <span className="alphabet-reading vi">{a.name}<SpeakButton text={a.name} size={25} /></span>
              <span className="alphabet-ipa">{a.ipa}</span>
              <span className="alphabet-zh">{a.zhApprox}</span>
              {a.note && <span className="alphabet-note">{a.note}</span>}
            </button>
          ))}
        </div>
        {!showAllLetters && <button type="button" className="btn btn-ghost reveal-button" onClick={() => setShowAllLetters(true)}>全部字母 <Icon name="arrow" size={17} /></button>}
      </section>

      <section className="section minimal-pairs-section">
        <div className="section-heading-row"><h2>易混音</h2><Icon name="headphones" size={24} /></div>
        <div className="minimal-pair-grid">
          <span className="sr-only">最小对立体</span>
          {MINIMAL_PAIRS.map((pair, index) => (
            <button type="button" key={pair.point} className="minimal-pair" onClick={() => setPairIndex(index)}>
              <span>{pair.pair.map((word, i) => <span key={`${word}-${i}`}><span className="vi">{word}</span>{i < pair.pair.length - 1 && <span className="vs">vs</span>}</span>)}</span>
              {pair.zh.map((zh, i) => <span className="sr-only" key={`${zh}-${i}`}>{zh}</span>)}
              <Icon name="play" size={17} />
            </button>
          ))}
        </div>
        <Popover open={pairIndex !== null} onClose={() => setPairIndex(null)} label="最小对立体听辨" className="pair-popover">
          {pairIndex !== null && MINIMAL_PAIRS[pairIndex] && (
            <div>
              <span className="eyebrow">最小对立体</span><h3>{MINIMAL_PAIRS[pairIndex].point}</h3>
              <div className="pair-listen-grid">{MINIMAL_PAIRS[pairIndex].pair.map((word, i) => (
                <div className="pair-word" key={`${word}-${i}`}><span className="vi">{word}</span><span>{MINIMAL_PAIRS[pairIndex].zh[i]}</span><SpeakButton text={word} size={44} /></div>
              ))}</div>
              <div className="pair-nav"><button className="icon-btn" aria-label="上一组" onClick={() => setPairIndex((pairIndex + MINIMAL_PAIRS.length - 1) % MINIMAL_PAIRS.length)}><Icon name="back" /></button><button className="icon-btn" aria-label="下一组" onClick={() => setPairIndex((pairIndex + 1) % MINIMAL_PAIRS.length)}><Icon name="arrow" /></button></div>
            </div>
          )}
        </Popover>
      </section>

      <section className="section sound-groups">
        {[...CONSONANT_GROUPS, ...VOWEL_GROUPS].map((group) => (
          <div className="sound-group" key={group.title}><h3>{group.title}</h3><div>{group.items.map((item) => (
            <div className="sound-chip" key={item.sound}><span className="vi">{item.sound}</span><SpeakButton text={item.example.vi} size={29} /><span className="vi">{item.example.vi}</span><span>{item.example.zh}</span></div>
          ))}</div></div>
        ))}
      </section>

      <section className="section">
        <div className="section-heading-row"><h2>标调规则</h2><span className="section-symbol vi">ê ư ơ</span></div>
        <div className="rule-cards">{TONE_RULES.map((rule, index) => (
          <button type="button" className="rule-card" key={rule.title} onClick={() => setRuleIndex(index)}>
            <span className="rule-index">0{index + 1}</span><h3>{rule.title}</h3>
            <div>{rule.examples?.map((example) => <span className="vi" key={example.vi}>{example.vi}</span>)}</div><Icon name="arrow" />
          </button>
        ))}</div>
        <Popover open={ruleIndex !== null} onClose={() => setRuleIndex(null)} label="标调规则" className="rule-popover">
          {ruleIndex !== null && TONE_RULES[ruleIndex] && <><h3>{TONE_RULES[ruleIndex].title}</h3><p>{TONE_RULES[ruleIndex].body}</p><div className="rule-examples">{TONE_RULES[ruleIndex].examples?.map((example) => <span key={example.vi}><span className="vi">{example.vi}</span><span>{example.zh}</span></span>)}</div></>}
        </Popover>
      </section>
      <ShadowingRecorder />
      <Link to="/practice?mode=untoned" className="btn btn-primary pronunciation-cta">练一组声调 <Icon name="arrow" size={19} /></Link>
    </div>
  );
}
